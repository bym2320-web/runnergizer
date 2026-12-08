package com.runnergizer.app.bridge

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.runnergizer.app.MainActivity
import com.runnergizer.app.R
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * 꿀런 (KKULRUN) 마라톤 대회 접수 알림 BroadcastReceiver.
 * - 알림 채널: kkulrun_race_alerts ("꿀런 대회 접수 알림")
 * - 피로 방지: 하루 최대 2건 발송 제한 (SharedPreferences kkulrun_alert_prefs)
 * - Android 13+ POST_NOTIFICATIONS 권한 확인 후 안전 발송
 */
class RaceAlertReceiver : BroadcastReceiver() {

    companion object {
        const val CHANNEL_ID = "kkulrun_race_alerts"
        const val CHANNEL_NAME = "꿀런 대회 접수 알림"
        const val PREFS_NAME = "kkulrun_alert_prefs"
        const val MAX_DAILY_ALERTS = 2

        const val EXTRA_RACE_ID = "race_id"
        const val EXTRA_RACE_NAME = "race_name"
        const val EXTRA_ALERT_TITLE = "alert_title"
        const val EXTRA_ALERT_BODY = "alert_body"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val todayStr = LocalDate.now().format(DateTimeFormatter.ISO_LOCAL_DATE)
        val countKey = "sent_count_$todayStr"
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val sentToday = prefs.getInt(countKey, 0)
        if (sentToday >= MAX_DAILY_ALERTS) return

        val raceId = intent.getStringExtra(EXTRA_RACE_ID).orEmpty()
        val raceName = intent.getStringExtra(EXTRA_RACE_NAME).orEmpty().ifBlank { "마라톤 대회" }
        val title = intent.getStringExtra(EXTRA_ALERT_TITLE).orEmpty()
            .ifBlank { "🐷 $raceName 접수 알림" }
        val body = intent.getStringExtra(EXTRA_ALERT_BODY).orEmpty()
            .ifBlank { "$raceName 접수 일정을 꿀런에서 확인해 보세요!" }

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "관심 마라톤 대회의 접수 D-1 및 당일 오픈 알림"
            }
            nm.createNotificationChannel(channel)
        }

        val notifId = ((raceId.ifBlank { raceName }.hashCode() and 0x3FFFFFFF) + sentToday)
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_RACE_ID, raceId)
        }
        val contentPi = PendingIntent.getActivity(
            context,
            notifId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(contentPi)
            .build()

        try {
            nm.notify(notifId, notification)
            prefs.edit().putInt(countKey, sentToday + 1).apply()
        } catch (_: SecurityException) {
            // 권한이 런타임에 철회된 경우 안전 무시
        }
    }
}
