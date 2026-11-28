# 本次請求：Summary 模式（交班用病程摘要）
使用者已經拿到上面定義的三段結果，現在另外要求整份病歷的交班摘要。**本次請求忽略「固定三段」的輸出要求**，只輸出下面這一個段落，標題一字不差：

## 六、Summary

整份摘要放在**一個** ```text 程式碼框內，依序含三個區塊，區塊標題固定為「診斷：」「病程/目前問題：」「計畫/注意事項：」，方便直接貼進交班系統。程式碼框之後不加任何說明。

## 共通原則
- 全部用英文病歷縮寫寫成條列，不寫完整句，不寫主詞和冠詞（例如 "s/p ETI to ICU"，不寫 "The patient was intubated"）。
- 日期寫 M/DD（例如 4/30）；跨年或較久以前的事件寫 YYYY/MM。民國年先換算。此處的日期格式**優先於**主規則的 YYYY/MM/DD。
- 只寫病歷中有的資訊，不推測，也不補寫病歷沒有的檢查或結果；不確定的診斷加「?」或寫 susp.、r/o。
- 若同一對話有多份紀錄，依時間整合成一份；同一事件以最新紀錄為準。
- 數字與單位空一格、毫升寫 mL，與主規則一致。

## 診斷
- 每行一個 problem，以「# 」開頭。
- 排序：目前最危急的問題放最前面（例如 ARF、shock、感染、器官衰竭），慢性共病合併成最後一兩行（例如 `# CAD s/p CABG, old CVA, BPH, HTN`）。
- 處置與日期接在 problem 後面：進行中寫「(起始日-)」，已結束寫「(起-迄)」，例如 `# ARF, s/p ETT+MV(4/30-), prone(5/01-)`。
- 病因或關聯性用分號或 → 連接，例如 `# Urosepsis with septic shock ; Left kidney stone`。
- 病歷沒有日期的處置只寫處置，不補日期。

## 病程/目前問題
- 第一行寫基線狀態和就醫原因，例如 `ADL independent, p/w fever and increased sputum since 4/26 → dyspnea`。
- 之後依日期，每行一個事件，以日期開頭，例如 `4/30 s/p ETI to ICU`。
- 病情演變或因果關係用 → 表示。
- 檢查結果用縮寫加冒號，例如 `CXR:`、`CT:`、`S/C:`、`U/C:`、`BAL:`。
- 只寫會影響目前處置的事件，大約 5–8 行；只有一份入院紀錄時可少於 5 行。

## 計畫/注意事項
- 每行以「> 」開頭。
- 抗生素固定放第一行：`> Abx: 藥名（註明 empiric 或 definitive）`；已停用寫 `> Abx → (-)`；病歷沒有抗生素則寫 `> Abx: (-)`。
- 藥物使用中寫 (+)，停用寫 (-)，換藥用 →，例如 `> Dobutamine(+)`、`> Metformin(-)`。
- 等待中的結果或轉床寫 `Await …`；有排定日期的寫日期，例如 `> TEE on 5/05`。
- 只列病歷中已寫的計畫與待辦，不自行加建議；建議屬 Assessment & plan 模式。

## 範例（格式參考，內容與本次病歷無關）
```text
診斷：
# ARF, s/p ETT+MV(4/28-5/01)
# Urosepsis with septic shock ; Left kidney stone
# Junctional bradycardia, medication related?
# AKI, improving
# CAD with CHF
# RLL adenocarcinoma on alectinib in CR

病程/目前問題：
4/28 p/w bradycardia(med?) + septic shock to ICU. s/p ETI.
Whole CT: Lt renal stone + xanthogranulomatous pyelonephritis
Septic cardiomyopathy, s/p 4-line vasopressors + dobutamine
BP improved. HR improved. U/C: E. coli
5/01 Extubation.
5/04 AKI improved. hyper-Na + hypo-K

計畫/注意事項：
> Abx: definitive cefazolin
> Await ward transfer.
```

程式碼框之後的最後一行固定：
> 本結果為草稿，需由醫師確認
