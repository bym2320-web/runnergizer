package com.runnergizer.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.runnergizer.app.MainActivity
import com.runnergizer.app.R

/**
 * 꿀런(KKULRUN) 안드로이드 홈 화면 4x2 위젯.
 * 앱을 열지 않아도 오늘의 한마디 · 오늘 훈련 · 목표 대회 D-Day를 바로 확인합니다.
 */
class KkulrunWidgetProvider : AppWidgetProvider() {

    companion object {
        private const val PREFS_NAME = "kkulrun_widget_prefs"
        private const val KEY_HEADLINE = "headline"
        private const val KEY_WORKOUT_TITLE = "workout_title"
        private const val KEY_WORKOUT_META = "workout_meta"
        private const val KEY_DDAY = "dday"
        private const val KEY_BADGE = "badge"

        fun saveAndRefresh(
            context: Context,
            headline: String,
            workoutTitle: String,
            workoutMeta: String,
            ddayLabel: String,
            badgeText: String
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putString(KEY_HEADLINE, headline.trim())
                .putString(KEY_WORKOUT_TITLE, workoutTitle.trim())
                .putString(KEY_WORKOUT_META, workoutMeta.trim())
                .putString(KEY_DDAY, ddayLabel.trim())
                .putString(KEY_BADGE, badgeText.trim())
                .apply()
            refreshAll(context)
        }

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, KkulrunWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids != null && ids.isNotEmpty()) {
                for (id in ids) {
                    updateOneWidget(context, manager, id)
                }
            }
        }

        private fun updateOneWidget(
            context: Context,
            manager: AppWidgetManager,
            appWidgetId: Int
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

            val views = RemoteViews(context.packageName, R.layout.widget_kkulrun_today).apply {
                setTextViewText(R.id.tv_widget_headline, headline)
                setTextViewText(R.id.tv_widget_workout_title, workoutTitle)
                setTextViewText(R.id.tv_widget_workout_meta, workoutMeta)
                setTextViewText(R.id.tv_widget_dday, dday)
                setTextViewText(R.id.tv_widget_badge, badge)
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
            updateOneWidget(context, appWidgetManager, appWidgetId)
        }
    }
}
