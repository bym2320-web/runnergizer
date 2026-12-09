package com.runnergizer.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import com.runnergizer.app.MainActivity
import com.runnergizer.app.R

/**
 * 꿀런(KKULRUN) 안드로이드 반응형 홈 화면 위젯 (4x1 컴팩트 ~ 4x2 풀 정보 자유 조절).
 * 1줄 크기에서는 핵심 한마디만 컴팩트하게, 2줄 이상에서는 이번 주 거리·에너지·수면·오늘 훈련까지 표시합니다.
 */
class KkulrunWidgetProvider : AppWidgetProvider() {

    companion object {
        private const val PREFS_NAME = "kkulrun_widget_prefs"
        private const val KEY_HEADLINE = "headline"
        private const val KEY_WORKOUT_TITLE = "workout_title"
        private const val KEY_WORKOUT_META = "workout_meta"
        private const val KEY_DDAY = "dday"
        private const val KEY_BADGE = "badge"
        private const val KEY_WEEK_KM = "week_km"
        private const val KEY_ENERGY = "energy"
        private const val KEY_SLEEP = "sleep"

        fun saveAndRefresh(
            context: Context,
            headline: String,
            workoutTitle: String,
            workoutMeta: String,
            ddayLabel: String,
            badgeText: String,
            weekKm: String = "",
            energyText: String = "",
            sleepText: String = ""
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString(KEY_HEADLINE, headline.trim())
                .putString(KEY_WORKOUT_TITLE, workoutTitle.trim())
                .putString(KEY_WORKOUT_META, workoutMeta.trim())
                .putString(KEY_DDAY, ddayLabel.trim())
                .putString(KEY_BADGE, badgeText.trim())
                .putString(KEY_WEEK_KM, weekKm.trim())
                .putString(KEY_ENERGY, energyText.trim())
                .putString(KEY_SLEEP, sleepText.trim())
                .apply()
            refreshAll(context)
        }

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, KkulrunWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids != null && ids.isNotEmpty()) {
                for (id in ids) {
                    val options = manager.getAppWidgetOptions(id)
                    updateOneWidget(context, manager, id, options)
                }
            }
        }

        private fun updateOneWidget(
            context: Context,
            manager: AppWidgetManager,
            appWidgetId: Int,
            options: Bundle?
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val headline = prefs.getString(KEY_HEADLINE, null).takeUnless { it.isNullOrBlank() }
                ?: "오늘도 부담 없이 내 페이스로 즐겁게 달려보자 🐷"
            val workoutTitle = prefs.getString(KEY_WORKOUT_TITLE, null).takeUnless { it.isNullOrBlank() }
                ?: "꿀런 열어서 오늘 훈련 확인하기"
            val workoutMeta = prefs.getString(KEY_WORKOUT_META, null).takeUnless { it.isNullOrBlank() }
                ?: "앱 열기 →"
            val dday = prefs.getString(KEY_DDAY, null).takeUnless { it.isNullOrBlank() }
                ?: "🌿 즐런"
            val badge = prefs.getString(KEY_BADGE, null).takeUnless { it.isNullOrBlank() }
                ?: "오늘의 컨디션"
            val weekKm = prefs.getString(KEY_WEEK_KM, null).takeUnless { it.isNullOrBlank() }
                ?: "0.0 km"
            val energy = prefs.getString(KEY_ENERGY, null).takeUnless { it.isNullOrBlank() }
                ?: "측정 대기"
            val sleep = prefs.getString(KEY_SLEEP, null).takeUnless { it.isNullOrBlank() }
                ?: "미연동"

            val minHeightDp = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110) ?: 110
            val isCompactOneRow = minHeightDp in 1..88
            val isUltraCompact = minHeightDp in 1..62

            val views = RemoteViews(context.packageName, R.layout.widget_kkulrun_today).apply {
                setTextViewText(R.id.tv_widget_headline, headline)
                setTextViewText(R.id.tv_widget_workout_title, workoutTitle)
                setTextViewText(R.id.tv_widget_workout_meta, workoutMeta)
                setTextViewText(R.id.tv_widget_dday, dday)
                setTextViewText(R.id.tv_widget_badge, badge)
                setTextViewText(R.id.tv_widget_week_km, weekKm)
                setTextViewText(R.id.tv_widget_energy, energy)
                setTextViewText(R.id.tv_widget_sleep, sleep)

                setViewVisibility(
                    R.id.ll_widget_metrics,
                    if (isCompactOneRow) View.GONE else View.VISIBLE
                )
                setViewVisibility(
                    R.id.ll_widget_workout_bar,
                    if (isUltraCompact) View.GONE else View.VISIBLE
                )
            }

            val launchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)

            manager.updateAppWidget(appWidgetId, views)
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
            updateOneWidget(context, appWidgetManager, appWidgetId, options)
        }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        updateOneWidget(context, appWidgetManager, appWidgetId, newOptions)
    }
}
