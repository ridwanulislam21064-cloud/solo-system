package com.zyphase.solosystem.lockdown

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.telecom.TelecomManager

/**
 * Centralized SharedPreferences-backed configuration & dynamic package whitelist
 * for Solo System Android Total Lockdown.
 */
object LockdownConfig {
    private const val PREFS_NAME = "solo_leveling_lockdown_prefs"
    private const val KEY_PENALTY_ACTIVE = "penalty_active"
    private const val KEY_LOCKDOWN_ENABLED = "lockdown_enabled"
    private const val KEY_ALLOW_PRODUCTIVITY = "allow_productivity_and_pdf"
    private const val KEY_ALLOW_GMAIL = "allow_gmail_and_classroom"
    private const val KEY_CUSTOM_PACKAGES = "custom_allowed_packages"

    const val PACKAGE_SYSTEM_APP = "com.zyphase.solosystem"
    const val PACKAGE_GEMINI = "com.google.android.apps.bard"
    const val PACKAGE_GOOGLE_DRIVE = "com.google.android.apps.docs"
    const val PACKAGE_ANDROID_SETTINGS = "com.android.settings"

    // Mandatory core apps that are ALWAYS permitted during a Penalty Zone
    private val MANDATORY_PACKAGES = setOf(
        PACKAGE_SYSTEM_APP,
        PACKAGE_GEMINI,
        "com.android.systemui",
        "com.android.phone",
        "com.android.server.telecom",
        "com.android.emergency",
        "com.samsung.android.incallui",
        "com.samsung.android.dialer"
    )

    // Google Productivity Suite & PDF viewers (enabled by default)
    private val PRODUCTIVITY_AND_PDF_PACKAGES = setOf(
        PACKAGE_GOOGLE_DRIVE,
        "com.google.android.apps.docs.editors.docs",
        "com.google.android.apps.docs.editors.sheets",
        "com.google.android.apps.docs.editors.slides",
        "com.google.android.keep",
        "com.google.android.calendar",
        "com.google.android.apps.nbu.files",
        "com.adobe.reader"
    )

    // Optional Gmail & Classroom packages (OFF by default)
    private val OPTIONAL_GMAIL_PACKAGES = setOf(
        "com.google.android.gm",
        "com.google.android.apps.classroom"
    )

    // Exact domain allowlist mirrored from PC lockdown-config.json (used by optional PenaltyVpnService)
    val VPN_ALLOWED_DOMAINS_CORE = setOf(
        "gemini.google.com",
        "bard.google.com",
        "accounts.google.com",
        "myaccount.google.com",
        "oauth2.googleapis.com",
        "gstatic.com",
        "googleapis.com",
        "googleusercontent.com",
        "apis.google.com",
        "firebaseio.com",
        "firestore.googleapis.com",
        "identitytoolkit.googleapis.com",
        "securetoken.googleapis.com"
    )

    val VPN_ALLOWED_DOMAINS_PRODUCTIVITY = setOf(
        "docs.google.com",
        "sheets.google.com",
        "slides.google.com",
        "forms.google.com",
        "drive.google.com",
        "drive.usercontent.google.com",
        "clients6.google.com",
        "keep.google.com",
        "calendar.google.com"
    )

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun isPenaltyActive(context: Context): Boolean =
        prefs(context).getBoolean(KEY_PENALTY_ACTIVE, false)

    fun isLockdownEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_LOCKDOWN_ENABLED, false)

    fun isEffectiveLockdownActive(context: Context): Boolean =
        isPenaltyActive(context) && isLockdownEnabled(context)

    fun isAllowProductivityAndPdf(context: Context): Boolean =
        prefs(context).getBoolean(KEY_ALLOW_PRODUCTIVITY, true)

    fun isAllowGmailAndClassroom(context: Context): Boolean =
        prefs(context).getBoolean(KEY_ALLOW_GMAIL, false)

    fun getCustomAllowedPackages(context: Context): Set<String> =
        prefs(context).getStringSet(KEY_CUSTOM_PACKAGES, emptySet()) ?: emptySet()

    fun updateFromSync(
        context: Context,
        penaltyActive: Boolean,
        lockdownEnabled: Boolean,
        allowProductivityAndPdf: Boolean = true,
        allowGmailAndClassroom: Boolean = false
    ) {
        val currentlyLocked = isEffectiveLockdownActive(context)
        val safeEnabled = if (currentlyLocked && penaltyActive && !lockdownEnabled) true else lockdownEnabled
        prefs(context).edit()
            .putBoolean(KEY_PENALTY_ACTIVE, penaltyActive)
            .putBoolean(KEY_LOCKDOWN_ENABLED, safeEnabled)
            .putBoolean(KEY_ALLOW_PRODUCTIVITY, allowProductivityAndPdf)
            .putBoolean(KEY_ALLOW_GMAIL, allowGmailAndClassroom)
            .apply()
    }

    fun emergencyOverrideUnlock(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_LOCKDOWN_ENABLED, false)
            .putBoolean(KEY_PENALTY_ACTIVE, false)
            .apply()
    }

    fun setCustomAllowedPackages(context: Context, packages: Set<String>) {
        prefs(context).edit()
            .putStringSet(KEY_CUSTOM_PACKAGES, packages)
            .apply()
    }

    /**
     * Dynamically resolves installed web browsers so Default Mode can block all browsers
     * while keeping native Gemini, Google Docs/Sheets/Slides/Drive, and PDF readers working.
     */
    fun getInstalledBrowserPackages(context: Context): Set<String> {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"))
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PackageManager.MATCH_ALL
        } else {
            0
        }
        val resolveInfos = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.packageManager.queryIntentActivities(
                intent,
                PackageManager.ResolveInfoFlags.of(flags.toLong())
            )
        } else {
            @Suppress("DEPRECATION")
            context.packageManager.queryIntentActivities(intent, flags)
        }
        return resolveInfos.mapNotNull { it.activityInfo?.packageName }.toSet()
    }

    /**
     * Dynamically resolves default Phone Dialer, active Keyboard (IME), and current app package.
     */
    private fun getDynamicEssentialPackages(context: Context): Set<String> {
        val dynamic = mutableSetOf<String>()
        dynamic.add(context.packageName)

        // Default Dialer / Emergency Calling
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val tm = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                tm?.defaultDialerPackage?.let { dynamic.add(it) }
            } catch (_: Exception) {}
        }

        // Active Keyboard (IME)
        try {
            val ime = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.DEFAULT_INPUT_METHOD
            )
            val imePkg = ime?.substringBefore("/")
            if (!imePkg.isNullOrBlank()) dynamic.add(imePkg)
        } catch (_: Exception) {}

        return dynamic
    }

    /**
     * Returns true if [packageName] is permitted during an active Penalty Zone.
     * Note: Android Settings and installed web browsers are explicitly blocked.
     */
    fun isPackageAllowed(context: Context, packageName: String): Boolean {
        if (packageName.isBlank()) return true
        // Block Android Settings during Penalty Zone to prevent force-stopping the blocker
        if (packageName == PACKAGE_ANDROID_SETTINGS) return false

        // Default Mode: block all installed web browsers
        if (getInstalledBrowserPackages(context).contains(packageName)) return false

        val allowed = mutableSetOf<String>()
        allowed.addAll(MANDATORY_PACKAGES)
        allowed.addAll(getDynamicEssentialPackages(context))
        allowed.addAll(getCustomAllowedPackages(context))

        if (isAllowProductivityAndPdf(context)) {
            allowed.addAll(PRODUCTIVITY_AND_PDF_PACKAGES)
        }
        if (isAllowGmailAndClassroom(context)) {
            allowed.addAll(OPTIONAL_GMAIL_PACKAGES)
        }
        return allowed.contains(packageName)
    }
}
