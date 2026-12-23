package com.zyphase.solosystem.lockdown

import android.app.AlertDialog
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Capacitor Plugin bridge connecting web-core (LockdownBridge / Firebase state)
 * with native Android SharedPreferences read by PenaltyBlockerService & PenaltyVpnService.
 * Also provides the hidden 5-second long-press emergency recovery gesture dialog.
 */
@CapacitorPlugin(name = "LockdownPlugin")
class LockdownPlugin : Plugin() {

    @PluginMethod
    fun syncLockdownState(call: PluginCall) {
        val penaltyActive = call.getBoolean("penaltyActive", false) ?: false
        val lockdownEnabled = call.getBoolean("lockdownEnabled", false) ?: false
        val flags = call.getObject("flags")
        val allowProd = flags?.getBoolean("allowProductivityAndPdf", true) ?: true
        val allowGmail = flags?.getBoolean("allowGmailAndClassroom", false) ?: false

        LockdownConfig.updateFromSync(
            context = context,
            penaltyActive = penaltyActive,
            lockdownEnabled = lockdownEnabled,
            allowProductivityAndPdf = allowProd,
            allowGmailAndClassroom = allowGmail
        )

        val ret = JSObject().apply {
            put("ok", true)
            put("effectiveActive", LockdownConfig.isEffectiveLockdownActive(context))
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun setCustomAllowedPackages(call: PluginCall) {
        val array = call.getArray("packages")
        val pkgs = mutableSetOf<String>()
        if (array != null) {
            for (i in 0 until array.length()) {
                val p = array.optString(i).trim()
                if (p.isNotEmpty()) pkgs.add(p)
            }
        }
        LockdownConfig.setCustomAllowedPackages(context, pkgs)
        call.resolve(JSObject().put("ok", true))
    }

    /**
     * Triggered from web-core by a hidden 5-second long-press on the version badge.
     * Shows a native confirmation dialog before releasing Android Penalty Lockdown.
     */
    @PluginMethod
    fun triggerEmergencyRecovery(call: PluginCall) {
        val act = activity
        if (act == null) {
            call.resolve(JSObject().put("unlocked", false))
            return
        }
        act.runOnUiThread {
            AlertDialog.Builder(act)
                .setTitle("[SYSTEM INTEGRITY OVERRIDE]")
                .setMessage(
                    "Emergency Recovery unlocks Android Total Lockdown and restores Settings/apps immediately. " +
                        "This override will be logged. Continue?"
                )
                .setNegativeButton("CANCEL") { dialog, _ ->
                    dialog.dismiss()
                    call.resolve(JSObject().put("unlocked", false))
                }
                .setPositiveButton("CONFIRM EMERGENCY UNLOCK") { dialog, _ ->
                    LockdownConfig.emergencyOverrideUnlock(context)
                    dialog.dismiss()
                    call.resolve(JSObject().put("unlocked", true))
                }
                .show()
        }
    }
}
