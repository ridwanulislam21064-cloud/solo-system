package com.zyphase.solosystem.lockdown

import android.accessibilityservice.AccessibilityService
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Battery-friendly Android AccessibilityService + Blood-Red Overlay Blocker.
 * Monitors foreground window packages while penaltyActive && lockdownEnabled are true.
 * Redirects any non-whitelisted app (including browsers and Android Settings) to the
 * [PENALTY ZONE: APP BLOCKED] overlay with quick-launch buttons for Gemini and Google Drive.
 */
class PenaltyBlockerService : AccessibilityService() {

    companion object {
        private const val CHANNEL_ID = "system_penalty_lockdown"
        private const val NOTIFICATION_ID = 47821
    }

    private var windowManager: WindowManager? = null
    private var overlayView: View? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        startForegroundIndicator()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = event.packageName?.toString() ?: return

        if (!LockdownConfig.isEffectiveLockdownActive(this)) {
            dismissBlockOverlay()
            return
        }

        if (LockdownConfig.isPackageAllowed(this, pkg)) {
            if (
                pkg == LockdownConfig.PACKAGE_SYSTEM_APP ||
                pkg == LockdownConfig.PACKAGE_GEMINI ||
                pkg == LockdownConfig.PACKAGE_GOOGLE_DRIVE
            ) {
                dismissBlockOverlay()
            }
            return
        }

        // Non-whitelisted app detected: bounce away & show Blood-Red Penalty Overlay
        performGlobalAction(GLOBAL_ACTION_HOME)
        showBlockOverlay(pkg)
    }

    override fun onInterrupt() {
        dismissBlockOverlay()
    }

    override fun onDestroy() {
        dismissBlockOverlay()
        super.onDestroy()
    }

    private fun startForegroundIndicator() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Solo System Penalty Lockdown",
                    NotificationManager.IMPORTANCE_LOW
                )
                val nm = getSystemService(NotificationManager::class.java)
                nm?.createNotificationChannel(channel)
                val notification = Notification.Builder(this, CHANNEL_ID)
                    .setContentTitle("Solo System — Total Lockdown Guard")
                    .setContentText("Monitoring active Penalty Zone enforcement.")
                    .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
                    .setOngoing(true)
                    .build()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
            } catch (_: Exception) {
                // Keep AccessibilityService alive even if foreground notification is restricted
            }
        }
    }

    private fun showBlockOverlay(blockedPkg: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            launchPackage(LockdownConfig.PACKAGE_SYSTEM_APP)
            return
        }

        dismissBlockOverlay()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#EE1A0306"))
            setPadding(56, 72, 56, 72)
        }

        val tag = TextView(this).apply {
            text = "! TOTAL LOCKDOWN ENGAGED !"
            textSize = 12f
            setTextColor(Color.parseColor("#FCA5A5"))
            gravity = Gravity.CENTER
        }

        val title = TextView(this).apply {
            text = "[PENALTY ZONE: APP BLOCKED]"
            textSize = 22f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(0, 18, 0, 18)
        }

        val desc = TextView(this).apply {
            text = "Blocked: $blockedPkg\n\nComplete your Penalty Quest and hold the Plank timer to 00:00 inside Solo System to unlock your phone."
            textSize = 14f
            setTextColor(Color.parseColor("#FECACA"))
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 36)
        }

        val btnSystem = makeButton("RETURN TO SOLO SYSTEM", "#991B1B") {
            dismissBlockOverlay()
            launchPackage(LockdownConfig.PACKAGE_SYSTEM_APP)
        }

        val btnGemini = makeButton("OPEN GOOGLE GEMINI", "#1D4ED8") {
            dismissBlockOverlay()
            launchPackage(LockdownConfig.PACKAGE_GEMINI)
        }

        val btnDrive = makeButton("OPEN GOOGLE DRIVE / PDFs", "#0F766E") {
            dismissBlockOverlay()
            launchPackage(LockdownConfig.PACKAGE_GOOGLE_DRIVE)
        }

        root.addView(tag)
        root.addView(title)
        root.addView(desc)
        root.addView(btnSystem)
        root.addView(btnGemini)
        root.addView(btnDrive)

        val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        )

        try {
            windowManager?.addView(root, params)
            overlayView = root
        } catch (_: Exception) {
            launchPackage(LockdownConfig.PACKAGE_SYSTEM_APP)
        }
    }

    private fun makeButton(label: String, bgHex: String, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = label
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor(bgHex))
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(0, 12, 0, 12)
            }
            layoutParams = lp
            setOnClickListener { onClick() }
        }
    }

    private fun dismissBlockOverlay() {
        overlayView?.let { view ->
            try {
                windowManager?.removeView(view)
            } catch (_: Exception) {}
        }
        overlayView = null
    }

    private fun launchPackage(packageName: String) {
        val intent = packageManager.getLaunchIntentForPackage(packageName) ?: return
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        try {
            startActivity(intent)
        } catch (_: Exception) {}
    }
}
