# KKULRUN (꿀런) — Design System (`DESIGN.md`)

## 1. Brand Overview
- **Product Name**: 꿀런 (KKULRUN)
- **Concept**: Warm Coral Orange · Friendly Running Coach · Mascot-Infused Mobile Running App
- **Tone & Mood**: 에너지 넘치고 친근한 러닝 메이트. 깔끔한 라이트 모드 기반의 카드 UI + 다크 스플래시/강조 포인트.
- **Target Platform**: Mobile App (Max width `480px`, Safe-area 대응, 하단 탭 내비게이션)

## 2. Color Palette
### Brand Colors
- **Primary Orange**: `#FC4C02` (`--rg-orange`)
- **Primary Hover**: `#E34402` (`--rg-orange-hover`)
- **Primary Deep**: `#C43800` (`--rg-orange-deep`)
- **Primary Light**: `#FF6E30` (`--rg-orange-light`)
- **Primary Soft Background**: `#FFF3ED` (`--rg-orange-soft`)
- **Primary Border**: `#FFD6C4` (`--rg-orange-border`)
- **Accent Amber**: `#FF9F1C` (`--rg-amber`)
- **Accent Gold**: `#FACC15` (`--rg-gold`)

### Neutrals
- **App Background**: `#F5F6F8` (`--rg-bg`)
- **Outer Canvas**: `#ECEEF2`
- **Card Surface**: `#FFFFFF` (`--rg-surface`)
- **Secondary Surface**: `#F9FAFB` (`--rg-surface-2`)
- **Glass Surface**: `rgba(255, 255, 255, 0.86)`
- **Dark Surface (Splash/Highlight)**: `#0B0F17`, `#141B29`, `#1E283B`
- **Primary Text**: `#111827` (`--rg-ink`)
- **Secondary Text**: `#374151` (`--rg-ink-2`)
- **Muted Text**: `#6B7280` (`--rg-muted`)
- **Subtle Text**: `#9CA3AF` (`--rg-subtle`)
- **Border**: `#E5E7EB` (`--rg-border`)

### Semantic Colors
- **Success (Green)**: `#10B981` (Soft: `#ECFDF5`)
- **Warning (Yellow)**: `#F59E0B` (Soft: `#FFFBEB`)
- **Danger (Red)**: `#EF4444` (Soft: `#FEF2F2`)
- **Info (Blue)**: `#3B82F6` (Soft: `#EFF6FF`)

## 3. Typography
- **Body / UI Font**: `'Pretendard', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif`
- **Display / Numeric Font**: `'Montserrat', 'Pretendard', sans-serif` (`font-variant-numeric: tabular-nums` 적용)
- **Base Size**: `15px`, Line height `1.5`, Letter spacing `-0.015em`
- **Korean Text**: `word-break: keep-all`

## 4. Shape, Elevation & Layout
- **Border Radius**:
  - XS: `8px` / SM: `12px` / MD: `18px` / LG: `24px` / XL: `30px` / Pill: `9999px`
- **Shadows**:
  - Card SM: `0 4px 14px rgba(11, 15, 23, 0.06)`
  - Card MD: `0 10px 28px rgba(11, 15, 23, 0.09)`
  - Primary CTA Glow: `0 10px 26px rgba(252, 76, 2, 0.28)`
- **Layout Metrics**:
  - Max Width: `480px`
  - Header Height: `58px`
  - Bottom Navigation Height: `68px`

## 5. Visual Assets & Mascots
- **App Icon**: `icon-512.png`
- **Mascots**: 친근한 돼지/꿀런 캐릭터 일러스트 (`hero`, `welcome`, `run`, `coach`, `calendar`, `shoe`, `sns`, `community`, `profile`)를 각 탭 및 기능 카드의 포인트로 활용.
