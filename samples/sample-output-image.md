> 本檔為把同一份虛構病歷畫成圖片後上傳（vision 輸入）所得的輸出範例，未經人工修改。

## 一、修改後全文
```text
ADMISSION NOTE (fictional)

Adm date: 2025/10/03
Chief complaint: fever and cough x 3 days
HPI: 78 y/o M with hx of DM type 2, CKD stage 3b, HTN. Pt complained of fever and cough for 3 days, with yellow sputum, and denied hemoptysis. Poor appetite and weakness. Poor oral intake x 2 days.
PMH:
- DM type 2, on metformin (dose adjusted due to CKD)
- CKD stage 3b, baseline Cr 1.8 mg/dL
- HTN, on amlodipine 5 mg QD

Vital signs: BT 38.2 °C, HR 104/min, BP 128/76, RR 22/min, SpO2 91% RA. Vital signs [unclear] after antipyretic.
PE: Decreased breath sounds over RLL with crackles. No peripheral edema. Alert, orientation ok.
Lab: WBC 15.2 x 10^9/L, CRP 128 mg/L, Cr 2.1 mg/dL, eGFR 28 mL/min/1.73 m2, K 4.9 mmol/L
CXR: Consolidation is seen in the right lower lobe.
```

## 二、修改說明
| 原文 | 修改後 | 原因 |
|---|---|---|
| Pt is complaining of fever and coughing since 3 day ago | Pt complained of fever and cough for 3 days | HPI 用過去式；since 與 ago 不可並用，day 應為複數；與 fever 並列改用名詞 cough |
| sputum is yellwo, denied hemoptysis | with yellow sputum, and denied hemoptysis | 拼字錯誤（yellwo）；改善句構 |
| Poor apetite and feel weak. | Poor appetite and weakness. | 拼字錯誤（apetite）；並列結構詞性不一致 |
| Taking oral intake poorly x 2 days. | Poor oral intake x 2 days. | 句構冗贅，改為慣用寫法 |
| (dose adjust due to CKD) | (dose adjusted due to CKD) | 應使用過去分詞 |
| vital signs ▯▯ after antipyretic. | Vital signs [unclear] after antipyretic. | 圖中兩字無法辨識（疑似中文字顯示異常），請核對原稿；如果你的意思是「改善」，請改成 "Vital signs improved after antipyretic."；若是「穩定」，請改成 "Vital signs stabilized after antipyretic."；句首大寫 |
| Breath sound decrease at RLL, with crackles | Decreased breath sounds over RLL with crackles | 詞性錯誤（decrease 應為形容詞 decreased），breath sounds 慣用複數，介系詞用 over |
| in right lower lobe | in the right lower lobe | 缺冠詞 |
| 38.2C、1.8mg/dl、28ml/min/1.73m2 等 8 處 | 38.2 °C、1.8 mg/dL、28 mL/min/1.73 m2 | 數字與單位間空格；dL、mL 大小寫統一 |
| 15.2 x10^9/L | 15.2 x 10^9/L | 乘號前後空格一致 |
| 5mg qd | 5 mg QD | 頻次縮寫統一大寫 |
| 114/10/03 | 2025/10/03 | 民國年換算 |

## 三、Problem list
```text
Active problems
1. Fever and productive cough with RLL consolidation
   BT 38.2 °C, HR 104/min, RR 22/min, SpO2 91% RA
   Yellow sputum, no hemoptysis; decreased breath sounds over RLL with crackles
   WBC 15.2 x 10^9/L, CRP 128 mg/L
   CXR: consolidation in right lower lobe
2. CKD stage 3b, Cr 2.1 mg/dL (baseline 1.8 mg/dL)
   eGFR 28 mL/min/1.73 m2, K 4.9 mmol/L; no peripheral edema
3. Poor appetite and poor oral intake x 2 days
   Weakness

Underlying
1. DM type 2
   On metformin (dose adjusted due to CKD)
2. HTN
   On amlodipine 5 mg QD; BP 128/76
```
原文沒有 Impression，因此 #1 依病歷所見症狀與影像命名，未直接寫 pneumonia。若你的 impression 是 CAP，可改為 "Community-acquired pneumonia, RLL"。CKD 放在 Active，原因是本次 Cr 高於 baseline，且 eGFR 28 已落在 G4 範圍，會直接影響抗生素劑量與 metformin 使用。原文未寫 AKI，因此不升級診斷；若確認 baseline 的時間點且符合 KDIGO 標準，可改寫為 "AKI on CKD stage 3b"。

## 四、Assessment & plan

### 1. Fever and productive cough with RLL consolidation
- **評估**
  - Fever、yellow sputum、RLL crackles、CXR RLL consolidation、WBC/CRP 上升，臨床上符合 pneumonia。
  - 生命徵象：SpO2 91% RA、HR 104、RR 22，需評估 sepsis 與嚴重度。CURB-65 目前 age ≥ 65 得 1 分，需補充 BUN 再評估。
  - 需補充以下資料再判斷 MDR 風險與 aspiration 可能：近 90 天住院或抗生素使用史、安養機構居住、吞嚥嗆咳史。
- **計畫**
  - Sputum Gram stain/culture；blood culture x 2，於抗生素前採檢。
  - Urine Streptococcus pneumoniae/Legionella antigen；influenza/COVID-19 rapid test。
  - 抽 BUN、Na、glucose、lactate，視需要加做 ABG。
  - Empiric antibiotics 依院內 CAP 指引，例如 ceftriaxone + azithromycin（或 doxycycline）。若選 levofloxacin，需依 eGFR 調整劑量。
  - O2 supplement，titrate to SpO2 92–96%。
  - f/u CBC/DC、CRP in 48–72 h。若 48–72 h 臨床未改善，follow-up CXR，並考慮 empyema/parapneumonic effusion。
  - 臨床穩定後評估 IV to PO switch。
- **注意事項**
  - Antipyretic 避免 NSAIDs，以 acetaminophen 為主。
  - Macrolide/fluoroquinolone 有 QT prolongation 風險，需確認 ECG 與 K/Mg。
  - Fluoroquinolone 在老年 DM 病人有 dysglycemia 與 tendinopathy 風險。
  - 78 歲住院病人注意 delirium、跌倒風險。

### 2. CKD stage 3b, Cr 2.1 mg/dL (baseline 1.8 mg/dL)
- **評估**
  - Cr 較 baseline 上升 0.3 mg/dL，可能為感染與 poor intake 導致的 prerenal 變化。是否符合 AKI 需確認 baseline Cr 的時間點，並補充 urine output、BUN、UA。
  - K 4.9 mmol/L 位於正常上限。
- **計畫**
  - f/u BUN/Cr、Na/K daily，至穩定為止。
  - 記錄 I/O 與 daily body weight。
  - 目前無 peripheral edema、BP 穩定，可適度補充 IVF，並依 volume status 調整。
- **注意事項**
  - 所有藥物依 eGFR 調整劑量。
  - 避免 NSAIDs、aminoglycosides、IV contrast 等腎毒性藥物或處置。
  - 避免 K 補充與含 K 輸液，持續監測 K。

### 3. Poor appetite and poor oral intake x 2 days
- **評估**
  - 可能與急性感染相關。需補充 BUN/Cr ratio、Na、glucose 評估 dehydration 與 dysglycemia。
- **計畫**
  - 進食前評估吞嚥功能。
  - 記錄 oral intake；若持續 poor intake，會診營養師。
  - 必要時 maintenance IVF。
- **注意事項**
  - Poor intake 加上降血糖藥物有 hypoglycemia 風險。
  - Weakness 合併 fever，跌倒風險高，須執行跌倒預防措施。

### Underlying problems
- **DM type 2**
  - 目前 eGFR 28（< 30），且為急性感染，建議 hold metformin，以避免 lactic acidosis 風險。
  - 監測 glucose AC/HS，視需要使用 insulin sliding scale。
  - HbA1c 如近期無資料可補驗。
- **HTN**
  - 續 amlodipine 5 mg QD。若出現 sepsis 相關低血壓，則 hold。
- **其他**
  - 需補充完整 home medication list 與 drug allergy history，再確認是否有其他需依腎功能調整的藥物。

> 本結果為草稿，需由醫師確認