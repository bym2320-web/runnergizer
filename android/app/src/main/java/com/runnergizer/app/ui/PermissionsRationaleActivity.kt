package com.runnergizer.app.ui

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.runnergizer.app.R

/**
 * Android Health Connect 개인정보 및 권한 사용 목적 안내 액티비티.
 * 사용자가 시스템 Health Connect 설정에서 '개인정보처리방침 보기'를 탭할 때 표시됩니다.
 */
class PermissionsRationaleActivity : AppCompatActivity() {

    companion object {
        private const val PRIVACY_POLICY_URL =
            "https://bym2320-web.github.io/runnergizer/privacy.html"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val pad = (24 * resources.displayMetrics.density).toInt()
        val gap = (10 * resources.displayMetrics.density).toInt()

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0B0E17"))
            isFillViewport = true
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad * 2, pad, pad * 2)
            gravity = Gravity.CENTER_VERTICAL
        }

        val titleView = TextView(this).apply {
            text = getString(R.string.health_rationale_title)
            setTextColor(Color.parseColor("#FC4C02"))
            textSize = 20f
            setPadding(0, 0, 0, pad / 2)
        }

        val bodyView = TextView(this).apply {
            text = getString(R.string.health_rationale_body)
            setTextColor(Color.parseColor("#F8FAFC"))
            textSize = 14.5f
            setLineSpacing(6f, 1.25f)
            setPadding(0, 0, 0, pad)
        }

        val policyButton = Button(this).apply {
            text = getString(R.string.health_rationale_policy_btn)
            setBackgroundColor(Color.parseColor("#1E293B"))
            setTextColor(Color.parseColor("#FDBA74"))
            setOnClickListener {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PRIVACY_POLICY_URL)))
                } catch (_: Exception) {}
            }
        }

        val okButton = Button(this).apply {
            text = getString(R.string.health_rationale_ok)
            setBackgroundColor(Color.parseColor("#FC4C02"))
            setTextColor(Color.WHITE)
            setOnClickListener { finish() }
        }

        val btnParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply {
            topMargin = gap
        }

        container.addView(titleView)
        container.addView(bodyView)
        container.addView(policyButton, btnParams)
        container.addView(okButton, btnParams)
        scroll.addView(container)
        setContentView(scroll)
    }
}
