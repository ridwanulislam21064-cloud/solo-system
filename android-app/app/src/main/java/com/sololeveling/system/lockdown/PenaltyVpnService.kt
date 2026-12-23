package com.sololeveling.system.lockdown

import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.nio.ByteBuffer
import kotlin.concurrent.thread

/**
 * Optional Local DNS-Allowlist VpnService Skeleton (Android).
 * Default Mode on Samsung Galaxy A50 blocks browsers via PenaltyBlockerService for lower battery usage.
 * Enable this VPN service if you want in-app DNS allowlisting permitting ONLY:
 *   - Gemini & Core Google Auth/CDN domains
 *   - Google Productivity Suite (Docs, Sheets, Slides, Drive, Forms, Keep, Calendar)
 *   - Firebase / System Sync endpoints
 * All other DNS queries receive NXDOMAIN/REFUSED while Penalty Zone is active.
 */
class PenaltyVpnService : VpnService() {

    companion object {
        private const val VPN_LOCAL_IP = "10.66.0.2"
        private const val VPN_DNS_IP = "10.66.0.1"
        private const val UPSTREAM_DNS = "8.8.8.8"
    }

    @Volatile
    private var running = false
    private var vpnInterface: ParcelFileDescriptor? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!LockdownConfig.isEffectiveLockdownActive(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        startDnsAllowlistTunnel()
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        try {
            vpnInterface?.close()
        } catch (_: Exception) {}
        vpnInterface = null
        super.onDestroy()
    }

    private fun startDnsAllowlistTunnel() {
        if (running) return
        val builder = Builder()
            .setSession("THE SYSTEM — Penalty DNS Allowlist")
            .addAddress(VPN_LOCAL_IP, 32)
            .addDnsServer(VPN_DNS_IP)
            // Route only the virtual DNS server IP through the tunnel to keep battery overhead minimal
            .addRoute(VPN_DNS_IP, 32)

        vpnInterface = builder.establish() ?: return
        running = true

        val pfd = vpnInterface ?: return
        thread(start = true, isDaemon = true, name = "PenaltyDnsVpn") {
            val input = FileInputStream(pfd.fileDescriptor)
            val output = FileOutputStream(pfd.fileDescriptor)
            val buffer = ByteArray(4096)

            while (running && LockdownConfig.isEffectiveLockdownActive(this)) {
                val len = try {
                    input.read(buffer)
                } catch (_: Exception) {
                    break
                }
                if (len <= 28) continue

                val queryDomain = extractDnsQueryDomain(buffer, len) ?: continue
                if (isDomainAllowed(queryDomain)) {
                    forwardDnsUpstream(buffer, len, output)
                } else {
                    sendDnsRefused(buffer, len, output)
                }
            }
            stopSelf()
        }
    }

    fun isDomainAllowed(rawDomain: String): Boolean {
        val host = rawDomain.trim().lowercase().trimEnd('.')
        if (host.isEmpty() || host == "google.com") return false

        val allowed = mutableSetOf<String>()
        allowed.addAll(LockdownConfig.VPN_ALLOWED_DOMAINS_CORE)
        if (LockdownConfig.isAllowProductivityAndPdf(this)) {
            allowed.addAll(LockdownConfig.VPN_ALLOWED_DOMAINS_PRODUCTIVITY)
        }
        if (LockdownConfig.isAllowGmailAndClassroom(this)) {
            allowed.add("mail.google.com")
            allowed.add("classroom.google.com")
        }
        return allowed.any { d -> host == d || host.endsWith(".$d") }
    }

    /**
     * Parses QNAME from an IPv4 + UDP (port 53) DNS query packet.
     */
    private fun extractDnsQueryDomain(packet: ByteArray, length: Int): String? {
        if ((packet[0].toInt() shr 4) != 4) return null // IPv4 only
        val ipHeaderLen = (packet[0].toInt() and 0x0F) * 4
        val protocol = packet[9].toInt() and 0xFF
        if (protocol != 17 || length < ipHeaderLen + 20) return null // UDP + 12-byte DNS header

        var offset = ipHeaderLen + 8 + 12 // IP + UDP + DNS header
        val labels = mutableListOf<String>()
        while (offset < length) {
            val labelLen = packet[offset].toInt() and 0xFF
            if (labelLen == 0) break
            offset += 1
            if (offset + labelLen > length) return null
            labels.add(String(packet, offset, labelLen, Charsets.US_ASCII))
            offset += labelLen
        }
        return if (labels.isNotEmpty()) labels.joinToString(".") else null
    }

    private fun forwardDnsUpstream(ipPacket: ByteArray, length: Int, tunOut: FileOutputStream) {
        val ipHeaderLen = (ipPacket[0].toInt() and 0x0F) * 4
        val dnsOffset = ipHeaderLen + 8
        val dnsLen = length - dnsOffset
        if (dnsLen <= 0) return

        val dnsPayload = ipPacket.copyOfRange(dnsOffset, length)
        val socket = DatagramSocket()
        protect(socket)
        socket.soTimeout = 2500
        try {
            val req = DatagramPacket(dnsPayload, dnsPayload.size, InetAddress.getByName(UPSTREAM_DNS), 53)
            socket.send(req)
            val respBuf = ByteArray(1500)
            val respPkt = DatagramPacket(respBuf, respBuf.size)
            socket.receive(respPkt)
            val reply = buildUdpIpv4Reply(ipPacket, ipHeaderLen, respBuf.copyOf(respPkt.length))
            tunOut.write(reply)
        } catch (_: Exception) {
            // Upstream timeout
        } finally {
            socket.close()
        }
    }

    private fun sendDnsRefused(ipPacket: ByteArray, length: Int, tunOut: FileOutputStream) {
        val ipHeaderLen = (ipPacket[0].toInt() and 0x0F) * 4
        val dnsOffset = ipHeaderLen + 8
        if (length <= dnsOffset + 12) return

        val dnsResp = ipPacket.copyOfRange(dnsOffset, length)
        // Set QR=1 (response) and RCODE=3 (NXDOMAIN)
        dnsResp[2] = (dnsResp[2].toInt() or 0x80).toByte()
        dnsResp[3] = ((dnsResp[3].toInt() and 0xF0) or 0x03).toByte()
        val reply = buildUdpIpv4Reply(ipPacket, ipHeaderLen, dnsResp)
        try {
            tunOut.write(reply)
        } catch (_: Exception) {}
    }

    private fun buildUdpIpv4Reply(origPacket: ByteArray, ipHeaderLen: Int, dnsPayload: ByteArray): ByteArray {
        val udpLen = 8 + dnsPayload.size
        val totalLen = 20 + udpLen
        val out = ByteBuffer.allocate(totalLen)

        // IPv4 header (swap src/dst)
        out.put(0x45.toByte())
        out.put(0x00.toByte())
        out.putShort(totalLen.toShort())
        out.putShort(0)
        out.putShort(0x4000.toShort())
        out.put(64.toByte())
        out.put(17.toByte()) // UDP
        out.putShort(0) // checksum filled below
        out.put(origPacket, 16, 4) // src = original dst
        out.put(origPacket, 12, 4) // dst = original src

        // UDP header (swap ports, checksum 0 for IPv4)
        out.put(origPacket, ipHeaderLen + 2, 2) // src port = 53
        out.put(origPacket, ipHeaderLen, 2)     // dst port = client port
        out.putShort(udpLen.toShort())
        out.putShort(0)
        out.put(dnsPayload)

        val bytes = out.array()
        val checksum = ipv4HeaderChecksum(bytes, 20)
        bytes[10] = (checksum shr 8).toByte()
        bytes[11] = (checksum and 0xFF).toByte()
        return bytes
    }

    private fun ipv4HeaderChecksum(buf: ByteArray, len: Int): Int {
        var sum = 0
        var i = 0
        while (i < len) {
            sum += ((buf[i].toInt() and 0xFF) shl 8) or (buf[i + 1].toInt() and 0xFF)
            i += 2
        }
        while ((sum shr 16) != 0) {
            sum = (sum and 0xFFFF) + (sum shr 16)
        }
        return sum.inv() and 0xFFFF
    }
}
