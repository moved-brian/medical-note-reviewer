> 本檔為 2026/11/27 以 `samples/sample-note.md`（虛構病歷）實際呼叫 claude-opus-5-5 產生的輸出範例，未經人工修改。

## 一、修改後全文

```text
ADMISSION NOTE (fictional)

Adm date: 2025/10/03
Chief complaint: fever and cough x 3 days
HPI: 78 y/o M with hx of DM type 2, CKD stage 3b, HTN. Pt complained of fever and cough for 3 days, with yellow sputum. Denied hemoptysis. Had poor appetite and felt weak. Poor oral intake x 2 days.
PMH:
- DM type 2, on metformin (dose adjusted due to CKD)
- CKD stage 3b, baseline Cr 1.8 mg/dL
- HTN, on amlodipine 5 mg QD

Vital signs: BT 38.2 °C, HR 104/min, BP 128/76, RR 22/min, SpO2 91% RA. Vital signs became stable after antipyretic use.
PE: Decreased breath sounds over RLL, with crackles. No peripheral edema. Alert, orientation ok.
Lab: WBC 15.2 x 10^9/L, CRP 128 mg/L, Cr 2.1 mg/dL, eGFR 28 mL/min/1.73 m2, K 4.9 mmol/L
CXR: Consolidation is seen in the right lower lobe.

Assessment: CAP in RLL, with CKD and DM.

Plan:
# IV fluid: NS 500 mL Q8H
# Antibiotic: ceftriaxone 2 g IV QD
# Switch to Augmentin 1 g PO BID once afebrile x 48 hr
# Antipyretic: acetaminophen 500 mg PO PRN
# Hold metformin (eGFR 28), check glucose AC & HS
# Repeat CBC and Cr tomorrow
```

## 二、修改說明

| 原文 | 修改後 | 原因 |
|---|---|---|
| > 注意：本檔為虛構（fictional）測試範例… | （未納入全文） | 屬使用者說明文字，非病歷內容，未放入修改後全文 |
| Pt is complaining of | Pt complained of | HPI 用過去式 |
| fever and coughing since 3 day ago | fever and cough for 3 days | 名詞並列不一致；"since … ago" 文法錯誤，持續時間用 for；day 應為複數 |
| sputum is yellwo, denied hemoptysis | with yellow sputum. Denied hemoptysis. | 拼字錯誤（yellwo）；原句主詞變成 sputum denied，拆句 |
| Poor apetite and feel weak. | Had poor appetite and felt weak. | 拼字錯誤（apetite）；時態不一致 |
| Taking oral intake poorly x 2 days. | Poor oral intake x 2 days. | 用字不自然，改為常用寫法 |
| (dose adjust due to CKD) | (dose adjusted due to CKD) | 應用過去分詞 |
| vital signs 穩定 after antipyretic. | Vital signs became stable after antipyretic use. | 中文改寫為英文；如果你的意思是退燒，請改成 "Fever subsided after antipyretic use."（SpO2 91% RA、HR 104 下寫 stable 易被質疑，建議寫明用藥後實際數值） |
| Breath sound decrease at RLL | Decreased breath sounds over RLL | 句構錯誤；聽診部位介系詞用 over |
| seen in right lower lobe | seen in the right lower lobe | 缺冠詞 |
| CAP at RLL | CAP in RLL | 介系詞 |
| CEFTRIAXONE | ceftriaxone | 學名一律小寫 |
| augmentin | Augmentin | 商品名字首大寫 |
| 114/10/03 | 2025/10/03 | 民國年換算 |
| 1.8mg/dl、5mg、38.2C、x10^9/L、128mg/L、500ml、2g、48hr 等 14 處 | 1.8 mg/dL、5 mg、38.2 °C、x 10^9/L、128 mg/L、500 mL、2 g、48 hr | 數字與單位間空格 |
| mg/dl（2 處）、ml（2 處） | mg/dL、mL | 單位大小寫統一 |
| qd（2 處）、q8h、bid、prn、po（2 處） | QD、Q8H、BID、PRN、PO | 頻次與途徑縮寫大小寫統一 |
| vital signs（句首） | Vital signs | 句首大寫 |

## 三、Problem list

```text
Active problems
1. CAP in RLL
   - Fever and cough with yellow sputum x 3 days; BT 38.2 °C, HR 104/min, RR 22/min, SpO2 91% RA
   - Decreased breath sounds over RLL, with crackles
   - WBC 15.2 x 10^9/L, CRP 128 mg/L
   - CXR: consolidation in the right lower lobe
   - ceftriaxone 2 g IV QD; plan to switch to Augmentin 1 g PO BID once afebrile x 48 hr
2. CKD stage 3b
   - Baseline Cr 1.8 mg/dL; Cr 2.1 mg/dL, eGFR 28 mL/min/1.73 m2, K 4.9 mmol/L
   - Poor oral intake x 2 days; NS 500 mL Q8H
3. DM type 2
   - metformin (dose adjusted due to CKD), held due to eGFR 28
   - Glucose AC & HS monitoring

Underlying
1. HTN
   - amlodipine 5 mg QD
```

CKD 放在 Active，因為本次 Cr 2.1 mg/dL 高於 baseline 1.8 mg/dL，且 eGFR 直接影響抗生素、metformin 與輸液決策；原文未下 AKI 診斷，故沿用 "CKD stage 3b"，若確認 Cr 於 48 小時內上升，可考慮更名為 "AKI on CKD stage 3b"。Poor oral intake 與 IVF 併入 CKD 項下，因與 volume status 及腎功能變化直接相關。DM 因本次停用 metformin 並監測血糖，列為 Active；HTN 本次無處置變更，列為 Underlying。

## 四、Assessment & plan

**1. CAP in RLL**
- **評估**
  - Febrile, tachycardia, tachypnea, WBC 15.2 → 符合 SIRS 條件，需評估是否合併 sepsis；qSOFA 1（RR ≥ 22）。
  - SpO2 91% RA，屬 hypoxemia，但 plan 中未提及給氧。
  - CURB-65 至少 1 分（age ≥ 65）；BUN 未記載，需補充 BUN 再評估嚴重度。
  - MRSA／Pseudomonas risk factors（近 90 天住院、IV antibiotics、過去培養結果）未記載，需補充。
  - 吞嚥功能與 aspiration risk 未記載。
- **計畫**
  - O2 supplement，keep SpO2 ≥ 92%；若惡化則 check ABG。
  - Sputum Gram stain/culture、blood culture x 2（若尚未採檢）；urine S. pneumoniae/Legionella antigen；依季節考慮 influenza/COVID-19 test。
  - 目前為 ceftriaxone monotherapy：住院 non-severe CAP 依 IDSA/ATS 2019，建議 β-lactam + macrolide（e.g. azithromycin）或 respiratory FQ，請考慮加上 atypical coverage。
  - f/u CBC/DC、CRP；依臨床進展決定是否 f/u CXR。
  - IV-to-PO switch 以 clinical stability 為準（afebrile、HR/RR/SpO2 穩定、可口服進食），不必限定 afebrile 48 hr；total duration ≥ 5 days。
- **注意事項**
  - Augmentin 1 g（875/125 mg）BID：eGFR < 30 不建議使用 875 mg 錠。換 PO 時若 eGFR 仍 < 30，建議改 Augmentin 500/125 mg Q12H，或依藥劑部腎功能劑量建議調整。
  - ceftriaxone 不需依腎功能調整劑量。
  - Acetaminophen PRN 未寫頻次與使用條件，建議寫明（e.g. Q6H PRN for BT > 38 °C），每日上限依院內規範。
  - 78 歲：注意 delirium、跌倒風險；出院前評估 pneumococcal/influenza vaccination。

**2. CKD stage 3b**
- **評估**
  - Cr 2.1 vs baseline 1.8（↑0.3 mg/dL）。若在 48 hr 內上升，即符合 KDIGO AKI stage 1，可能為 prerenal（poor oral intake、fever）或 infection-related；需補充 baseline Cr 的檢驗日期。
  - K 4.9 mmol/L，在正常上限附近。
- **計畫**
  - f/u Cr，同時 check BUN、Na/K（原 plan 僅有 Cr）。
  - 監測 I/O、urine output、body weight。
  - NS 500 mL Q8H（1.5 L/day）：每日重新評估 volume status，進食改善後減量或停止。
  - 若 Cr 未改善：check UA、urine Na/Cr（FENa）。
- **注意事項**
  - 所有藥物依 eGFR 調整劑量；避免 NSAIDs、顯影劑等 nephrotoxins。
  - 高齡 CKD 病人輸液時注意 fluid overload；肺部已有 crackles，需追蹤 SpO2 與呼吸音變化。
  - K 4.9：避免含 K 輸液及 K 補充。

**3. DM type 2**
- **評估**
  - 入院血糖值與 HbA1c 未記載，需補充。
  - 感染加上進食差，高血糖與低血糖風險並存。
- **計畫**
  - Hold metformin：eGFR 28 < 30 屬禁忌，同意停用。
  - Glucose AC & HS；依血糖考慮 RI sliding scale，non-ICU 目標約 140–180 mg/dL。
  - 若近期無 HbA1c，建議 check HbA1c。
- **注意事項**
  - 出院前依 eGFR 重新評估降血糖藥：eGFR < 30 不宜恢復 metformin；可考慮腎功能友善之替代藥物（e.g. linagliptin 不需依腎功能調整）。
  - 進食差期間注意低血糖。

**Underlying problems**
- HTN：plan 未註明 amlodipine 5 mg QD 是否續用，請寫明 continue 或 hold；發燒、進食差及可能 volume depletion 期間注意 hypotension。

> 本結果為草稿，需由醫師確認