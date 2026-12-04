export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 PARAMETRELERİ (V7.8.6 TAM SENKRON)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";
    const LOT_SIZE = 0.50;                        // CANLI LOT: 0.50 LOT SABİT (+$11 TP = +$550)
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. CANLI XM SPREAD ($0.80)

    // MODÜL A: V7.6 OPTİMUM İKİZ DİP/TEPE (38m TAZE HAFIZA / 7m 2.AYAK)
    const V7_MIN_WAVE = 8.00;                     // SON 120 DK MİN. DALGA BÜYÜKLÜĞÜ ($8.00 ONS)
    const V7_LEG1_LOOKBACK = 38;                  // 1. AYAK TAZE HAFIZA PENCERESİ (38 DK)
    const V7_REC_LOOKBACK = 7;                    // 2. AYAK OPTİMUM KIRILIM PENCERESİ (SON 7 MUM)
    const V7_RSI_LOW_EXTREME = 28.0;              // 1. AYAK AŞIRI SATIM RSI(14) EŞİĞİ (<= 28)
    const V7_RSI_HIGH_EXTREME = 72.0;             // 1. AYAK AŞIRI ALIM RSI(14) EŞİĞİ (>= 72)
    const V7_MIN_RSI_DIV = 3.0;                   // 2. AYAK MİN. NET RSI UYUMSUZLUK FARKI (+3 PUAN)
    const V7_PAIR_TOLERANCE = 1.50;               // İKİZ TEPE / DİP YAKINLIK PAYI ($1.50 ONS)
    const V7_MAX_SWEEP_UNDERCUT = 1.00;           // YENİ KIRILIMI ENGELLEYEN MAKS. İĞNE PAYI ($1.00)
    const V7_STRUCT_LOOKBACK = 17;                // KALKAN 2: 17 MUMLUK OPTİMUM BOYUN ÇİZGİSİ KIRILIMI
    const V7_EMA_BRAKE_PERIOD = 20;               // ŞELALE FRENİ: EMA 20
    const V7_EMA_MID_PERIOD = 50;                 // KALKAN 1 & 3: EMA 50 MERDİVEN & YÖN KİLİDİ ORTALAMASI
    const V7_EMA_MACRO_PERIOD = 200;              // KALKAN 1: EMA 200 MAKRO TREND ORTALAMASI
    const V7_STAIR_SLOPE_30M = 2.50;              // SON 30 DK EMA 200 MERDİVEN EĞİM EŞİĞİ ($2.50 ONS)
    const V7_MAX_EMA_SLOPE_10M = 3.50;            // SON 10 DK DİK ŞELALE EĞİM LİMİTİ ($3.50)
    const V7_MIN_CONFIRM_BODY = 0.60;             // TEYİT MUMU MİN. DOLU GÖVDE ($0.60 ONS)

    // MODÜL B: AKTİF YAY — YÜKSEK AYAK & ÜÇLÜ EMA YAY KIRILIMI (45m / 8m SIKIŞMA)
    const MODB_ENABLED = true;                    // YÜKSEK AYAK (HL/LH) YAY KIRILIM MOTORU AKTİF
    const MODB_MIN_WAVE = 15.00;                  // SON 120 DK MİN. ÖN DALGA BÜYÜKLÜĞÜ ($15.00 ONS)
    const MODB_LEG1_LOOKBACK = 45;                // 1. AYAK HAFIZA BAŞLANGICI (45 DK ÖNCE)
    const MODB_LEG1_SKIP = 10;                    // 1. AYAK HAFIZA BİTİŞİ (10 DK ÖNCE)
    const MODB_COIL_LEN = 8;                      // SON 8 MUMLUK YAY SIKIŞMA VE KIRILIM PENCERESİ
    const MODB_HL_MIN_OFFSET = 1.50;              // 2. AYAK MİN. YÜKSEK KALMA FARKI (>$1.50 ONS)
    const MODB_HL_MAX_OFFSET = 6.50;              // 2. AYAK MAKS. YÜKSEK KALMA FARKI (<=$6.50 ONS)
    const MODB_MIN_RSI_DIV = 6.0;                 // MODÜL B MİN. RSI GÜÇLENME FARKI (+6 PUAN)
    const MODB_MAX_COIL_HEIGHT = 4.50;            // SON 8 MUM MAKS. SIKIŞMA YÜKSEKLİĞİ ($4.50 -> SL GÜVENLİĞİ)
    const MODB_MIN_CONFIRM_BODY = 0.65;           // YAY KIRILIM MUMU MİN. DOLU GÖVDE ($0.65 ONS)

    // MODÜL C: GERÇEK SALINIM AVCISI (55m / 12m 2-AYAK + >=$25 DALGA + TEPEDEN/DİPTEN GİRİŞ KALKANI)
    const MODC_ENABLED = true;                    // GERÇEK SALINIM MOTORU AKTİF
    const MODC_MIN_WAVE = 25.00;                  // SON 120 DK MİN. AKTİF SALINIM DALGASI ($25.00 ONS)
    const MODC_LEG1_LOOKBACK = 55;                // 1. AYAK HAFIZA BAŞLANGICI (55 DK ÖNCE)
    const MODC_LEG2_LEN = 12;                     // SON 12 MUMLUK 2. AYAK PENCERESİ
    const MODC_BRK_LEN = 8;                       // SON 8 MUMLUK LOKAL ZİRVE/DİP KIRILIM PENCERESİ
    const MODC_RSI_LOW = 38.0;                    // YÜKSELİŞ TRENDİNDE 1. AYAK UCUZLUK RSI (<= 38.0)
    const MODC_RSI_HIGH = 62.0;                   // DÜŞÜŞ TRENDİNDE 1. AYAK PAHALILIK RSI (>= 62.0)
    const MODC_UNDERCUT = 1.00;                   // 2. AYAK MAKS. İĞNE ESNEME PAYI ($1.00 ONS)
    const MODC_HL_MAX_OFFSET = 8.00;              // 2. AYAK MAKS. YÜKSEK DİP / DÜŞÜK TEPE PAYI ($8.00 ONS)
    const MODC_MIN_RSI_DIV = 3.0;                 // 2. AYAK MİN. RSI UYUMSUZLUK FARKI (+3.0 PUAN)
    const MODC_MIN_CONFIRM_BODY = 0.60;           // SALINIM KIRILIM MUMU MİN. DOLU GÖVDE ($0.60 ONS)
    const MODC_MAX_ENTRY_RSI_LONG = 65.0;         // TEPEDEN LONG ENGELİ: GİRİŞ MUMU RSI <= 65.0 OLMALI
    const MODC_MIN_ENTRY_RSI_SHORT = 35.0;        // DİPTEN SHORT ENGELİ: GİRİŞ MUMU RSI >= 35.0 OLMALI

    // SABİT TEK HEDEF (+$11.00 TP = +$550) VE SIKI STOP (-$6.00 SL = -$300) SİSTEMİ
    const V7_TP_DOLLAR = 11.00;                   // SABİT TEK HEDEF (+$11.00 ONS = +$550 @ 0.50 LOT)
    const V7_SL_DOLLAR = 6.00;                    // SIKI DİP/TEPE STOPU (-$6.00 ONS = -$300 @ 0.50 LOT)
    const V7_STEP_LOCKS = [];                     // KADEMELİ STOP KAPALI: DOĞRUDAN +$11.00 NET TP ALINIR
    const LIVE_TICK_TOLERANCE = 0.25;             // MUM KAPANIŞINDAN SONRAKİ ANLIK 25 SENTLİK TİTREME PAYI

    const DAILY_CLOSE_LOCK_START = 0.50;          // GECE 00:30 (TR) GÜNLÜK KAPANIŞ ÖNCESİ GİRİŞ KİLİDİ BAŞLANGICI
    const DAILY_CLOSE_LOCK_END = 2.50;            // GECE 02:30 (TR) ASYA SIĞ AÇILIŞ SONRASI KİLİT BİTİŞİ
    const SIGNAL_COOLDOWN_MS = 10 * 60 * 1000;    // SİNYALLER ARASI 10 DK SOĞUMA
    const DOUBLE_SL_COOLDOWN_MS = 30 * 60 * 1000; // ÜST ÜSTE 2 GERÇEK SL SONRASI 30 DK MOLA
    const MAX_WINDOW_GAP_MS = 35 * 60 * 1000;     // AÇILIŞ GAP MUMU KORUMASI (20 TAZE MUM)
    const MAX_FEED_STALE_MS = 35 * 1000;          // XM VERİSİ 35 SN'DEN ESKİYSE BEKLE
    const startTime = Date.now();

    async function sendTelegramAlert(text) {
      const targets = [TG_CHANNEL_ID, TG_ADMIN_ID];
      for (const target of targets) {
        try {
          await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: target, text, parse_mode: 'HTML' })
          });
        } catch (e) {}
      }
    }

    async function patchFirebaseSignal(sigKey, payload) {
      try {
        await fetch(`${FIREBASE_BASE_URL}/gold_signals/${sigKey}.json`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (e) {}
    }

    function calculateRSIArray(closes, period = 14) {
      const out = new Array(closes.length).fill(50);
      if (closes.length <= period) return out;

      let gainSum = 0;
      let lossSum = 0;
      for (let i = 1; i <= period; i++) {
        const diff = closes[i] - closes[i - 1];
        if (diff > 0) gainSum += diff;
        else lossSum += -diff;
      }

      let avgGain = gainSum / period;
      let avgLoss = lossSum / period;
      out[period] = 100 - 100 / (1 + avgGain / Math.max(avgLoss, 1e-9));

      const alpha = 1 / period;
      for (let i = period + 1; i < closes.length; i++) {
        const diff = closes[i] - closes[i - 1];
        const gain = diff > 0 ? diff : 0;
        const loss = diff < 0 ? -diff : 0;
        avgGain = gain * alpha + avgGain * (1 - alpha);
        avgLoss = loss * alpha + avgLoss * (1 - alpha);
        out[i] = 100 - 100 / (1 + avgGain / Math.max(avgLoss, 1e-9));
      }
      return out;
    }

    function calculateEMAArray(closes, period = 20) {
      const out = new Array(closes.length).fill(0);
      if (closes.length === 0) return out;
      const k = 2 / (period + 1);
      let ema = closes[0];
      out[0] = ema;
      for (let i = 1; i < closes.length; i++) {
        ema = closes[i] * k + ema * (1 - k);
        out[i] = ema;
      }
      return out;
    }

    function mathMin(a, b) {
      return a < b ? a : b;
    }

    function getTurkeyDateObj(ts = Date.now()) {
      return new Date(ts + 3 * 3600 * 1000);
    }

    function formatTrDateKey(dateObj) {
      const y = dateObj.getUTCFullYear();
      const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dateObj.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }

    const nowUtc3 = getTurkeyDateObj();
    const dayOfWeek = nowUtc3.getUTCDay();
    const hourUtc3 = nowUtc3.getUTCHours();
    const minUtc3 = nowUtc3.getUTCMinutes();
    const hourDec = hourUtc3 + minUtc3 / 60;

    // =========================================================================
    // 1. GECE 00:00 GÜNLÜK ÖZET RAPORU
    // =========================================================================
    if (hourUtc3 === 0 && minUtc3 <= 5) {
      const yesterdayUtc3 = getTurkeyDateObj(Date.now() - 12 * 3600 * 1000);
      const reportDateKey = formatTrDateKey(yesterdayUtc3);

      const lastReportRes = await fetch(`${FIREBASE_BASE_URL}/last_daily_summary_date.json`);
      const lastSentDate = await lastReportRes.json();

      if (lastSentDate !== reportDateKey) {
        await fetch(`${FIREBASE_BASE_URL}/last_daily_summary_date.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reportDateKey)
        });

        const gsRes = await fetch(`${FIREBASE_BASE_URL}/gold_signals.json`);
        const allSignals = (await gsRes.json()) || {};
        const daySignals = Object.values(allSignals).filter(s => {
          if (!s || !s.createdAt || s.status === 'SKIPPED_BY_BRIDGE') return false;
          return formatTrDateKey(getTurkeyDateObj(s.createdAt)) === reportDateKey;
        });

        let tpCount = 0;
        let slCount = 0;
        let openCount = 0;
        let totalDollarMove = 0;
        let totalNetUsd = 0;

        for (const s of daySignals) {
          const sigLot = s.lotSize || LOT_SIZE;
          const move = Number(s.realizedDollar || 0);
          if (s.status === 'TP_HIT') {
            tpCount++;
            totalDollarMove += move;
            totalNetUsd += move * sigLot * 100;
          } else if (s.status === 'SL_HIT') {
            slCount++;
            totalDollarMove += move;
            totalNetUsd += move * sigLot * 100;
          } else if (s.status === 'OPEN') {
            openCount++;
          }
        }

        const totalClosed = tpCount + slCount;
        const winRate = totalClosed > 0 ? Math.round((tpCount / totalClosed) * 100) : 0;
        const signPrefix = totalDollarMove >= 0 ? "+" : "";

        const summaryMsg =
          `📊 <b>GÜNLÜK XAUUSD SİNYAL ÖZETİ (${reportDateKey})</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `📌 <b>Toplam İşlenen Sinyal:</b> ${daySignals.length} Adet\n` +
          `🎯 <b>Sabit TP (+$11) Kapanışı:</b> ${tpCount} Adet\n` +
          `🛑 <b>Stop-Loss (SL):</b> ${slCount} Adet\n` +
          `⏳ <b>Açık Kalan:</b> ${openCount} Adet\n` +
          `📈 <b>Başarı Oranı:</b> %${winRate}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 <b>Net Ons Hareketi:</b> <b>${signPrefix}$${totalDollarMove.toFixed(2)}</b>\n` +
          `💵 <b>Net Kasa Karşılığı:</b> <b>${totalNetUsd >= 0 ? '+' : ''}$${totalNetUsd.toFixed(2)}</b>`;

        await sendTelegramAlert(summaryMsg);
      }
    }

    if (dayOfWeek === 0 || dayOfWeek === 6) {
      return res.status(200).json({ status: "WEEKEND_CLOSED", message: "Hafta sonu altın piyasası kapalı." });
    }

    // =========================================================================
    // 2. CANLI XM GLOBAL MT5 MUM VE FİYAT BESLEMESİ
    // =========================================================================
    async function fetchXmMt5GoldData() {
      try {
        const feedRes = await fetch(`${FIREBASE_BASE_URL}/mt5_live_feed.json`);
        const feed = await feedRes.json();

        if (!feed || !Array.isArray(feed.candles) || feed.candles.length < 210) {
          return null;
        }

        const ageMs = Date.now() - (feed.updatedAt || 0);
        if (ageMs > MAX_FEED_STALE_MS) {
          return { stale: true, ageSec: Math.round(ageMs / 1000) };
        }

        const candles = feed.candles.map(c => ({
          time: Number(c.time),
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close)
        })).sort((a, b) => a.time - b.time);

        const bid = Number(feed.bid) || candles[candles.length - 1].close;
        const ask = Number(feed.ask) || candles[candles.length - 1].close;
        const currentPrice = Number(feed.mid) || candles[candles.length - 1].close;
        const spread = parseFloat((ask - bid).toFixed(2));

        return {
          stale: false,
          currentPrice,
          bid,
          ask,
          spread,
          candles,
          source: `XM_MT5:${feed.server || "XMGlobal"}`
        };
      } catch (e) {
        return null;
      }
    }

    async function fetchSignalsState() {
      const [gsRes, lsRes] = await Promise.all([
        fetch(`${FIREBASE_BASE_URL}/gold_signals.json`),
        fetch(`${FIREBASE_BASE_URL}/last_gold_signal_ts.json`)
      ]);
      return {
        signals: (await gsRes.json()) || {},
        lastTs: (await lsRes.json()) || 0
      };
    }

    let goldData = await fetchXmMt5GoldData();
    if (!goldData) {
      return res.status(200).json({ status: "WAITING_XM_MT5_FEED" });
    }
    if (goldData.stale) {
      return res.status(200).json({ status: "STALE_XM_MT5_FEED", ageSec: goldData.ageSec });
    }

    let goldSignals = {};
    let lastSignalTimestamp = 0;

    try {
      const state = await fetchSignalsState();
      goldSignals = state.signals;
      lastSignalTimestamp = state.lastTs;
    } catch (e) {}

    // =========================================================================
    // MODÜL 1: AÇIK POZİSYON VE SABİT TP (+$11) / SL (-$6) İZLEME
    // =========================================================================
    async function evaluateOpenGoldSignals(xmData) {
      let openCount = 0;

      for (const [sigKey, sig] of Object.entries(goldSignals)) {
        if (!sig || sig.status !== 'OPEN') continue;

        if (sig.vpsExecuted === true && sig.mt5Status && sig.mt5Status !== 'EXECUTED') {
          sig.status = 'SKIPPED_BY_BRIDGE';
          await patchFirebaseSignal(sigKey, { status: 'SKIPPED_BY_BRIDGE', closedAt: Date.now() });
          continue;
        }

        if (sig.vpsExecuted === false && sig.createdAt && (Date.now() - sig.createdAt) > 90000) {
          sig.status = 'SKIPPED_BY_BRIDGE';
          await patchFirebaseSignal(sigKey, { status: 'SKIPPED_BY_BRIDGE', closedAt: Date.now() });
          continue;
        }

        openCount++;

        const isBuy = sig.direction === 'BUY';
        const isExecutedOnMt5 = (sig.vpsExecuted === true && sig.mt5Status === 'EXECUTED');
        const entryRef = Number(sig.mt5EntryPrice || sig.entry);
        const closeCheckPrice = isBuy ? xmData.bid : xmData.ask;
        const diffDollar = isBuy ? (closeCheckPrice - entryRef) : (entryRef - closeCheckPrice);

        const locks = Array.isArray(sig.stepLocks) ? sig.stepLocks : V7_STEP_LOCKS;
        let activeSlPrice = Number(sig.mt5SlPrice || sig.sl);
        if (!isExecutedOnMt5 && locks.length > 0 && diffDollar > 0) {
          let updatedSl = activeSlPrice;
          for (const [trig, lockGain] of locks) {
            if (diffDollar >= Number(trig)) {
              const candidateSl = parseFloat((isBuy ? entryRef + Number(lockGain) : entryRef - Number(lockGain)).toFixed(2));
              if (isBuy && candidateSl > updatedSl + 0.05) updatedSl = candidateSl;
              if (!isBuy && candidateSl < updatedSl - 0.05) updatedSl = candidateSl;
            }
          }
          if (Math.abs(updatedSl - activeSlPrice) > 0.05) {
            activeSlPrice = updatedSl;
            sig.sl = updatedSl;
            await patchFirebaseSignal(sigKey, { sl: updatedSl });
          }
        }

        const targetTp = Number(sig.tpDist || Math.abs(sig.tp - sig.entry));
        const currentSlHit = isBuy ? (xmData.bid <= activeSlPrice - 0.35) : (xmData.ask >= activeSlPrice + 0.35);

        const isClosedOnMt5 = sig.mt5Closed === true;
        const realizedMove = isClosedOnMt5 && sig.mt5RealizedDollar !== undefined
          ? Number(sig.mt5RealizedDollar)
          : diffDollar;
        const finalExitPrice = isClosedOnMt5 && sig.mt5ClosePrice
          ? Number(sig.mt5ClosePrice)
          : closeCheckPrice;

        const fallbackTpHit = !isExecutedOnMt5 ? (diffDollar >= targetTp) : (diffDollar >= targetTp + 0.35);
        const fallbackSlHit = !isExecutedOnMt5 ? (isBuy ? xmData.bid <= activeSlPrice : xmData.ask >= activeSlPrice) : currentSlHit;

        if ((isClosedOnMt5 && realizedMove >= -0.05) || (fallbackTpHit && realizedMove >= 0) || (fallbackSlHit && realizedMove >= 0)) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          const usedLot = sig.lotSize || LOT_SIZE;
          const estNetUsd = sig.mt5ProfitUsd !== undefined
            ? Number(sig.mt5ProfitUsd).toFixed(2)
            : (cleanRealized * usedLot * 100).toFixed(2);

          let tpLabel = `TEK HEDEF (TP +$${targetTp.toFixed(0)}) GELDİ 🎯`;
          if (cleanRealized < targetTp - 0.80) {
            tpLabel = "MANUEL / KÂRDA KAPANIŞ 🎯";
          }

          const tpMsg =
            `🎯 <b>XAUUSD (GOLD) | ${tpLabel}</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || 'V7_8_6_TP11'})\n` +
            `💵 <b>XM Giriş:</b> <code>$${entryRef.toFixed(2)}</code> | <b>Çıkış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
            `💰 <b>Sonuç:</b> <b>+${cleanRealized.toFixed(2)}$ Ons</b> (${usedLot.toFixed(2)} Lot: <b>+$${estNetUsd}</b>)`;

          await sendTelegramAlert(tpMsg);
          await patchFirebaseSignal(sigKey, {
            status: 'TP_HIT',
            exitPrice: finalExitPrice,
            closedAt: closedAtNow,
            realizedDollar: cleanRealized
          });
          sig.status = 'TP_HIT';
          openCount--;
          continue;
        }

        if ((isClosedOnMt5 && realizedMove < -0.05) || (fallbackSlHit && realizedMove < -0.05)) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          const usedLot = sig.lotSize || LOT_SIZE;
          const estLossUsd = sig.mt5ProfitUsd !== undefined
            ? Math.abs(Number(sig.mt5ProfitUsd)).toFixed(2)
            : Math.abs(cleanRealized * usedLot * 100).toFixed(2);

          const slMsg =
            `🛑 <b>XAUUSD (GOLD) | SIKI STOP KAPANIŞI</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || 'V7_8_6_TP11'})\n` +
            `💵 <b>XM Giriş:</b> <code>$${entryRef.toFixed(2)}</code> | <b>Çıkış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
            `💸 <b>Zarar:</b> <b>-$${Math.abs(cleanRealized).toFixed(2)} Ons</b> (${usedLot.toFixed(2)} Lot: <b>-$${estLossUsd}</b>)`;

          await sendTelegramAlert(slMsg);
          await patchFirebaseSignal(sigKey, {
            status: 'SL_HIT',
            exitPrice: finalExitPrice,
            closedAt: closedAtNow,
            realizedDollar: cleanRealized
          });
          sig.status = 'SL_HIT';
          openCount--;
        }
      }

      return openCount;
    }

    // =========================================================================
    // MODÜL 2: ÜÇLÜ MOTOR TARAMA FONKSİYONU (MUM ATLAMASIZ TAM BID SENKRONU)
    // =========================================================================
    function scanTripleEngineOnData(xmData) {
      const loopTr = getTurkeyDateObj();
      const dOw = loopTr.getUTCDay();
      const hDec = loopTr.getUTCHours() + loopTr.getUTCMinutes() / 60;

      if (dOw === 5 && hDec >= 22.5) {
        return { earlyExit: { status: "FRIDAY_CLOSE_LOCK", mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11" } };
      }
      if (hDec >= DAILY_CLOSE_LOCK_START && hDec < DAILY_CLOSE_LOCK_END) {
        return { earlyExit: { status: "DAILY_CLOSE_ROLLOVER_LOCK", windowTr: "00:30-02:30", mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11" } };
      }

      const closedSorted = Object.values(goldSignals)
        .filter(s => s && (s.status === 'TP_HIT' || s.status === 'SL_HIT') && s.closedAt)
        .sort((a, b) => b.closedAt - a.closedAt);

      if (
        closedSorted.length >= 2 &&
        closedSorted[0].status === 'SL_HIT' &&
        closedSorted[1].status === 'SL_HIT' &&
        (Date.now() - closedSorted[0].closedAt) < DOUBLE_SL_COOLDOWN_MS
      ) {
        const remainMin = Math.ceil((DOUBLE_SL_COOLDOWN_MS - (Date.now() - closedSorted[0].closedAt)) / 60000);
        return { earlyExit: { status: "DOUBLE_SL_30M_COOLDOWN", remainingMinutes: remainMin, mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11" } };
      }

      if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
        return { earlyExit: { status: "COOLDOWN", mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11" } };
      }

      if (xmData.spread > MAX_ALLOWED_SPREAD) {
        return { standby: { status: "HIGH_SPREAD_FILTERED", spread: xmData.spread, mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11" } };
      }

      const candles = xmData.candles;
      const currentCandle = candles[candles.length - 1];
      const windowSpanMs = currentCandle.time - candles[candles.length - 21].time;
      if (windowSpanMs > MAX_WINDOW_GAP_MS) {
        return { earlyExit: { status: "MARKET_OPEN_WARMUP", mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11" } };
      }

      const closedCandles = candles.slice(0, candles.length - 1);
      const L = closedCandles.length - 1;
      if (L < 200) {
        return { earlyExit: { status: "INSUFFICIENT_HISTORY", mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11" } };
      }

      const c1 = closedCandles[L];
      const closesArr = closedCandles.map(c => c.close);
      const rsi14Arr = calculateRSIArray(closesArr, 14);
      const ema20Arr = calculateEMAArray(closesArr, V7_EMA_BRAKE_PERIOD);
      const ema50Arr = calculateEMAArray(closesArr, V7_EMA_MID_PERIOD);
      const ema200Arr = calculateEMAArray(closesArr, V7_EMA_MACRO_PERIOD);

      const ema20Now = ema20Arr[L];
      const ema50Now = ema50Arr[L];
      const ema200Now = ema200Arr[L];
      const ema20Slope10m = ema20Now - ema20Arr[L - 10];
      const ema200Slope30m = ema200Now - ema200Arr[L - 30];
      const allEmaHigh = Math.max(ema20Now, ema50Now, ema200Now);
      const allEmaLow = Math.min(ema20Now, ema50Now, ema200Now);

      const bullStaircase = (ema50Now > ema200Now) && (ema200Slope30m >= V7_STAIR_SLOPE_30M);
      const bearStaircase = (ema50Now < ema200Now) && (ema200Slope30m <= -V7_STAIR_SLOPE_30M);

      const reqLongBrakeEma = bearStaircase ? Math.max(ema20Now, ema50Now) : ema20Now;
      const reqShortBrakeEma = bullStaircase ? mathMin(ema20Now, ema50Now) : ema20Now;

      let buyDirLockedBySl = false;
      let sellDirLockedBySl = false;

      if (closedSorted.length > 0 && closedSorted[0].status === 'SL_HIT') {
        const lastSl = closedSorted[0];
        const slClosedAt = Number(lastSl.closedAt || 0);

        if (lastSl.direction === 'SELL') {
          let resetBelowEma50 = false;
          for (let i = 0; i <= L; i++) {
            if ((closedCandles[i].time + 60000) > slClosedAt && closedCandles[i].close < ema50Arr[i]) {
              resetBelowEma50 = true;
              break;
            }
          }
          if (!resetBelowEma50) sellDirLockedBySl = true;
        } else if (lastSl.direction === 'BUY') {
          let resetAboveEma50 = false;
          for (let i = 0; i <= L; i++) {
            if ((closedCandles[i].time + 60000) > slClosedAt && closedCandles[i].close > ema50Arr[i]) {
              resetAboveEma50 = true;
              break;
            }
          }
          if (!resetAboveEma50) buyDirLockedBySl = true;
        }
      }

      const slice120 = closedCandles.slice(-120);
      const hi120 = Math.max(...slice120.map(c => c.high));
      const lo120 = Math.min(...slice120.map(c => c.low));
      const waveRange = hi120 - lo120;
      const bodySize = Math.abs(c1.close - c1.open);

      // MOTOR A: İKİZ DİP / TEPE (MT5 BID MUMU İLE BID FİYATI EŞLEŞTİRİLDİ)
      const prevLeg1Candles = closedCandles.slice(L - V7_LEG1_LOOKBACK, L - V7_REC_LOOKBACK);
      const prevLeg1Rsi = rsi14Arr.slice(L - V7_LEG1_LOOKBACK, L - V7_REC_LOOKBACK);
      const prevDipLow = Math.min(...prevLeg1Candles.map(c => c.low));
      const prevDipRsi = Math.min(...prevLeg1Rsi);
      const prevTopHigh = Math.max(...prevLeg1Candles.map(c => c.high));
      const prevTopRsi = Math.max(...prevLeg1Rsi);

      const recCandles = closedCandles.slice(-V7_REC_LOOKBACK);
      const recRsi = rsi14Arr.slice(-V7_REC_LOOKBACK);
      const recLow = Math.min(...recCandles.map(c => c.low));
      const recRsiL = Math.min(...recRsi);
      const recHigh = Math.max(...recCandles.map(c => c.high));
      const recRsiH = Math.max(...recRsi);

      const structCandles = closedCandles.slice(L - V7_STRUCT_LOOKBACK, L);
      const hhStruct = Math.max(...structCandles.map(c => c.high));
      const llStruct = Math.min(...structCandles.map(c => c.low));

      const noWaterfallCrash = (c1.close > reqLongBrakeEma) && (ema20Slope10m > -V7_MAX_EMA_SLOPE_10M);
      const modADipConfirmed =
        !buyDirLockedBySl &&
        (waveRange >= V7_MIN_WAVE) &&
        (prevDipRsi <= V7_RSI_LOW_EXTREME) &&
        (recLow <= prevDipLow + V7_PAIR_TOLERANCE) &&
        (recLow >= prevDipLow - V7_MAX_SWEEP_UNDERCUT) &&
        (recRsiL >= prevDipRsi + V7_MIN_RSI_DIV) &&
        (rsi14Arr[L] >= 42.0) &&
        (c1.close > c1.open) &&
        (bodySize >= V7_MIN_CONFIRM_BODY) &&
        (c1.close > hhStruct) &&
        noWaterfallCrash &&
        (xmData.bid >= reqLongBrakeEma - LIVE_TICK_TOLERANCE);

      const noRocketSpike = (c1.close < reqShortBrakeEma) && (ema20Slope10m < V7_MAX_EMA_SLOPE_10M);
      const modATopConfirmed =
        !modADipConfirmed &&
        !sellDirLockedBySl &&
        (waveRange >= V7_MIN_WAVE) &&
        (prevTopRsi >= V7_RSI_HIGH_EXTREME) &&
        (recHigh >= prevTopHigh - V7_PAIR_TOLERANCE) &&
        (recHigh <= prevTopHigh + V7_MAX_SWEEP_UNDERCUT) &&
        (recRsiH <= prevTopRsi - V7_MIN_RSI_DIV) &&
        (rsi14Arr[L] <= 58.0) &&
        (c1.close < c1.open) &&
        (bodySize >= V7_MIN_CONFIRM_BODY) &&
        (c1.close < llStruct) &&
        noRocketSpike &&
        (xmData.bid <= reqShortBrakeEma + LIVE_TICK_TOLERANCE);

      // MOTOR B: AKTİF YAY
      const modBLeg1Candles = closedCandles.slice(L - MODB_LEG1_LOOKBACK, L - MODB_LEG1_SKIP);
      const modBLeg1Rsi = rsi14Arr.slice(L - MODB_LEG1_LOOKBACK, L - MODB_LEG1_SKIP);
      const modBPrevDipLow = Math.min(...modBLeg1Candles.map(c => c.low));
      const modBPrevDipRsi = Math.min(...modBLeg1Rsi);
      const modBPrevTopHigh = Math.max(...modBLeg1Candles.map(c => c.high));
      const modBPrevTopRsi = Math.max(...modBLeg1Rsi);

      const modBRecCandles = closedCandles.slice(-MODB_COIL_LEN);
      const modBRecRsi = rsi14Arr.slice(-MODB_COIL_LEN);
      const modBRecLow = Math.min(...modBRecCandles.map(c => c.low));
      const modBRecRsiL = Math.min(...modBRecRsi);
      const modBRecHigh = Math.max(...modBRecCandles.map(c => c.high));
      const modBRecRsiH = Math.max(...modBRecRsi);

      const modBPrevCoilCandles = closedCandles.slice(L - MODB_COIL_LEN, L);
      const modBHhPrev = Math.max(...modBPrevCoilCandles.map(c => c.high));
      const modBLlPrev = Math.min(...modBPrevCoilCandles.map(c => c.low));
      const modBCoilHeightLong = modBHhPrev - modBRecLow;
      const modBCoilHeightShort = modBRecHigh - modBLlPrev;

      const modBDipConfirmed =
        MODB_ENABLED &&
        !modADipConfirmed &&
        !modATopConfirmed &&
        !buyDirLockedBySl &&
        (waveRange >= MODB_MIN_WAVE) &&
        (modBPrevDipRsi <= V7_RSI_LOW_EXTREME) &&
        (modBRecLow > modBPrevDipLow + MODB_HL_MIN_OFFSET) &&
        (modBRecLow <= modBPrevDipLow + MODB_HL_MAX_OFFSET) &&
        (modBRecRsiL >= modBPrevDipRsi + MODB_MIN_RSI_DIV) &&
        (modBCoilHeightLong <= MODB_MAX_COIL_HEIGHT) &&
        (rsi14Arr[L] >= 48.0) &&
        (c1.close > c1.open) &&
        (bodySize >= MODB_MIN_CONFIRM_BODY) &&
        (c1.close > modBHhPrev) &&
        (c1.close > allEmaHigh) &&
        (xmData.bid >= allEmaHigh - LIVE_TICK_TOLERANCE);

      const modBTopConfirmed =
        MODB_ENABLED &&
        !modADipConfirmed &&
        !modATopConfirmed &&
        !modBDipConfirmed &&
        !sellDirLockedBySl &&
        (waveRange >= MODB_MIN_WAVE) &&
        (modBPrevTopRsi >= V7_RSI_HIGH_EXTREME) &&
        (modBRecHigh < modBPrevTopHigh - MODB_HL_MIN_OFFSET) &&
        (modBRecHigh >= modBPrevTopHigh - MODB_HL_MAX_OFFSET) &&
        (modBRecRsiH <= modBPrevTopRsi - MODB_MIN_RSI_DIV) &&
        (modBCoilHeightShort <= MODB_MAX_COIL_HEIGHT) &&
        (rsi14Arr[L] <= 52.0) &&
        (c1.close < c1.open) &&
        (bodySize >= MODB_MIN_CONFIRM_BODY) &&
        (c1.close < modBLlPrev) &&
        (c1.close < allEmaLow) &&
        (xmData.bid <= allEmaLow + LIVE_TICK_TOLERANCE);

      // MOTOR C: KORUMALI SALINIM AVCISI
      const modCLeg1Candles = closedCandles.slice(L - MODC_LEG1_LOOKBACK, L - MODC_LEG2_LEN);
      const modCLeg1Rsi = rsi14Arr.slice(L - MODC_LEG1_LOOKBACK, L - MODC_LEG2_LEN);
      const modCPrevDipLow = Math.min(...modCLeg1Candles.map(c => c.low));
      const modCPrevDipRsi = Math.min(...modCLeg1Rsi);
      const modCPrevTopHigh = Math.max(...modCLeg1Candles.map(c => c.high));
      const modCPrevTopRsi = Math.max(...modCLeg1Rsi);

      const modCRecCandles = closedCandles.slice(-MODC_LEG2_LEN);
      const modCRecRsi = rsi14Arr.slice(-MODC_LEG2_LEN);
      const modCRecLow = Math.min(...modCRecCandles.map(c => c.low));
      const modCRecRsiL = Math.min(...modCRecRsi);
      const modCRecHigh = Math.max(...modCRecCandles.map(c => c.high));
      const modCRecRsiH = Math.max(...modCRecRsi);

      const modCBrkCandles = closedCandles.slice(L - MODC_BRK_LEN, L);
      const modCHhBrk = Math.max(...modCBrkCandles.map(c => c.high));
      const modCLlBrk = Math.min(...modCBrkCandles.map(c => c.low));
      const modCUpEmaReq = Math.max(ema20Now, ema50Now);
      const modCDnEmaReq = Math.min(ema20Now, ema50Now);

      const modCDipConfirmed =
        MODC_ENABLED &&
        !modADipConfirmed &&
        !modATopConfirmed &&
        !modBDipConfirmed &&
        !modBTopConfirmed &&
        !buyDirLockedBySl &&
        (waveRange >= MODC_MIN_WAVE) &&
        (ema50Now > ema200Now) &&
        (modCPrevDipRsi <= MODC_RSI_LOW) &&
        (modCRecLow >= modCPrevDipLow - MODC_UNDERCUT) &&
        (modCRecLow <= modCPrevDipLow + MODC_HL_MAX_OFFSET) &&
        (modCRecRsiL >= modCPrevDipRsi + MODC_MIN_RSI_DIV) &&
        (rsi14Arr[L] <= MODC_MAX_ENTRY_RSI_LONG) &&
        (c1.close > modCHhBrk) &&
        (c1.close > modCUpEmaReq) &&
        (c1.close > c1.open) &&
        (bodySize >= MODC_MIN_CONFIRM_BODY) &&
        (xmData.bid >= modCUpEmaReq - LIVE_TICK_TOLERANCE);

      const modCTopConfirmed =
        MODC_ENABLED &&
        !modADipConfirmed &&
        !modATopConfirmed &&
        !modBDipConfirmed &&
        !modBTopConfirmed &&
        !modCDipConfirmed &&
        !sellDirLockedBySl &&
        (waveRange >= MODC_MIN_WAVE) &&
        (ema50Now < ema200Now) &&
        (modCPrevTopRsi >= MODC_RSI_HIGH) &&
        (modCRecHigh <= modCPrevTopHigh + MODC_UNDERCUT) &&
        (modCRecHigh >= modCPrevTopHigh - MODC_HL_MAX_OFFSET) &&
        (modCRecRsiH <= modCPrevTopRsi - MODC_MIN_RSI_DIV) &&
        (rsi14Arr[L] >= MODC_MIN_ENTRY_RSI_SHORT) &&
        (c1.close < modCLlBrk) &&
        (c1.close < modCDnEmaReq) &&
        (c1.close < c1.open) &&
        (bodySize >= MODC_MIN_CONFIRM_BODY) &&
        (xmData.bid <= modCDnEmaReq + LIVE_TICK_TOLERANCE);

      const anyDipConfirmed = modADipConfirmed || modBDipConfirmed || modCDipConfirmed;
      const anyTopConfirmed = modATopConfirmed || modBTopConfirmed || modCTopConfirmed;

      if (anyDipConfirmed || anyTopConfirmed) {
        const isBuy = anyDipConfirmed;
        const isModC = isBuy ? modCDipConfirmed : modCTopConfirmed;
        const isModB = !isModC && (isBuy ? modBDipConfirmed : modBTopConfirmed);
        const entry = isBuy ? xmData.ask : xmData.bid;

        let activeBrakeVal = isBuy ? reqLongBrakeEma : reqShortBrakeEma;
        let brakeLabel = (isBuy && bearStaircase) || (!isBuy && bullStaircase)
          ? `EMA50 Merdiven & ${V7_STRUCT_LOOKBACK}m Boyun`
          : `EMA20 & ${V7_STRUCT_LOOKBACK}m Boyun`;

        if (isModB) {
          activeBrakeVal = isBuy ? allEmaHigh : allEmaLow;
          brakeLabel = `Modül B Üçlü EMA & ${MODB_COIL_LEN}m Yay Kırılımı`;
        } else if (isModC) {
          activeBrakeVal = isBuy ? modCUpEmaReq : modCDnEmaReq;
          brakeLabel = `Modül C 55m/12m Salınım & RSI(${isBuy ? '<=65' : '>=35'}) Kalkanı`;
        }

        const engineModule = isModC
          ? "MOD_C_REAL_SWING"
          : (isModB ? "MOD_B_ACTIVE_COIL" : "MOD_A_TWIN_V76");

        const setupType = isModC
          ? (isBuy ? "MOD_C_SALINIM_LONG" : "MOD_C_SALINIM_SHORT")
          : (isModB
            ? (isBuy ? "MOD_B_YAY_LONG" : "MOD_B_YAY_SHORT")
            : (isBuy ? "V7_6_DIP_LONG" : "V7_6_TEPE_SHORT"));

        const rsiL1 = isModC
          ? (isBuy ? modCPrevDipRsi : modCPrevTopRsi)
          : (isModB ? (isBuy ? modBPrevDipRsi : modBPrevTopRsi) : (isBuy ? prevDipRsi : prevTopRsi));
        const rsiL2 = isModC
          ? (isBuy ? modCRecRsiL : modCRecRsiH)
          : (isModB ? (isBuy ? modBRecRsiL : modBRecRsiH) : (isBuy ? recRsiL : recRsiH));
        const refExt = isModC
          ? (isBuy ? modCRecLow : modCRecHigh)
          : (isModB ? (isBuy ? modBRecLow : modBRecHigh) : (isBuy ? recLow : recHigh));

        return {
          closedBarTime: c1.time,
          newSignal: {
            id: `gold_${Date.now()}`,
            symbol: MT5_SYMBOL,
            source: xmData.source,
            engineModule,
            setupType,
            direction: isBuy ? "BUY" : "SELL",
            lotSize: LOT_SIZE,
            entry: parseFloat(entry.toFixed(2)),
            tpDist: V7_TP_DOLLAR,
            slDist: V7_SL_DOLLAR,
            tp: parseFloat((isBuy ? entry + V7_TP_DOLLAR : entry - V7_TP_DOLLAR).toFixed(2)),
            sl: parseFloat((isBuy ? entry - V7_SL_DOLLAR : entry + V7_SL_DOLLAR).toFixed(2)),
            stepLocks: V7_STEP_LOCKS,
            waveRange: parseFloat(waveRange.toFixed(2)),
            ema20: parseFloat(ema20Now.toFixed(2)),
            ema50: parseFloat(ema50Now.toFixed(2)),
            ema200: parseFloat(ema200Now.toFixed(2)),
            brakeEma: parseFloat(activeBrakeVal.toFixed(2)),
            brakeLabel,
            rsiLeg1: parseFloat(rsiL1.toFixed(1)),
            rsiLeg2: parseFloat(rsiL2.toFixed(1)),
            refExtreme: parseFloat(refExt.toFixed(2)),
            closedCandleTime: c1.time,
            status: "OPEN",
            vpsExecuted: false,
            createdAt: Date.now()
          }
        };
      }

      return {
        closedBarTime: c1.time,
        standby: {
          status: "SCANNING_TRIPLE_ENGINE_V7_8_6_SYNC",
          bid: xmData.bid,
          ask: xmData.ask,
          spread: xmData.spread,
          lotSize: LOT_SIZE,
          tpDollar: V7_TP_DOLLAR,
          slDollar: V7_SL_DOLLAR,
          lastClosedBarTime: c1.time,
          moduleA: `${V7_LEG1_LOOKBACK}m/${V7_REC_LOOKBACK}m Twin`,
          moduleB: `${MODB_LEG1_LOOKBACK}m/${MODB_COIL_LEN}m ActiveCoil`,
          moduleC: `${MODC_LEG1_LOOKBACK}m/${MODC_LEG2_LEN}m RealSwing(RSI<=65/>=35)`,
          waveRange120m: parseFloat(waveRange.toFixed(2)),
          ema20: parseFloat(ema20Now.toFixed(2)),
          ema50: parseFloat(ema50Now.toFixed(2)),
          ema200: parseFloat(ema200Now.toFixed(2)),
          ema200Slope30m: parseFloat(ema200Slope30m.toFixed(2)),
          bullStaircase,
          bearStaircase,
          buyDirLockedBySl,
          sellDirLockedBySl,
          rsi14: parseFloat(rsi14Arr[L].toFixed(1)),
          mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11_SYNC"
        }
      };
    }

    // =========================================================================
    // MODÜL 3: 50 SANİYELİK KESİNTİSİZ TAKİP & MUM ATLAMASIZ TARAMA DÖNGÜSÜ
    // =========================================================================
    let activeCount = await evaluateOpenGoldSignals(goldData);
    let lastStandbyPayload = null;
    let triggeredSignal = null;
    let lastCheckedBarTime = 0;

    if (activeCount === 0) {
      const firstScan = scanTripleEngineOnData(goldData);
      if (firstScan.earlyExit) {
        return res.status(200).json(firstScan.earlyExit);
      }
      if (firstScan.newSignal) {
        triggeredSignal = firstScan.newSignal;
      } else {
        lastStandbyPayload = firstScan.standby;
        lastCheckedBarTime = firstScan.closedBarTime || 0;
      }
    }

    while (!triggeredSignal && (Date.now() - startTime) < 50000) {
      await new Promise(r => setTimeout(r, 3000));

      const [freshData, freshState] = await Promise.all([
        fetchXmMt5GoldData(),
        fetchSignalsState().catch(() => null)
      ]);
      if (freshState) {
        goldSignals = freshState.signals || goldSignals;
        lastSignalTimestamp = freshState.lastTs || lastSignalTimestamp;
      }
      if (!freshData || freshData.stale) continue;
      goldData = freshData;

      activeCount = await evaluateOpenGoldSignals(goldData);
      if (activeCount > 0) continue;

      const latestClosedBar = goldData.candles[goldData.candles.length - 2]?.time || 0;
      if (latestClosedBar > lastCheckedBarTime) {
        const scanRes = scanTripleEngineOnData(goldData);
        if (scanRes.earlyExit) {
          return res.status(200).json(scanRes.earlyExit);
        }
        if (scanRes.newSignal) {
          triggeredSignal = scanRes.newSignal;
          break;
        }
        lastStandbyPayload = scanRes.standby;
        lastCheckedBarTime = scanRes.closedBarTime || latestClosedBar;
      }
    }

    if (!triggeredSignal) {
      if (activeCount > 0) {
        return res.status(200).json({
          status: "TRACKING_XM_MT5_POSITION",
          bid: goldData.bid,
          ask: goldData.ask,
          lotSize: LOT_SIZE,
          mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11_SYNC"
        });
      }
      return res.status(200).json(lastStandbyPayload || { status: "SCANNING_TRIPLE_ENGINE_V7_8_6_SYNC" });
    }

    // =========================================================================
    // MODÜL 4: SİNYALİ FIREBASE'E YAZ VE TELEGRAM BİLDİRİMİ GÖNDER
    // =========================================================================
    await Promise.all([
      fetch(`${FIREBASE_BASE_URL}/gold_signals/${triggeredSignal.id}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(triggeredSignal)
      }),
      fetch(`${FIREBASE_BASE_URL}/last_gold_signal_ts.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Date.now())
      })
    ]);

    const isBuy = triggeredSignal.direction === "BUY";
    const isModC = triggeredSignal.engineModule === "MOD_C_REAL_SWING";
    const isModB = triggeredSignal.engineModule === "MOD_B_ACTIVE_COIL";

    const titleTag = isModC
      ? `MODÜL C GERÇEK SALINIM (${MODC_LEG1_LOOKBACK}m/${MODC_LEG2_LEN}m)`
      : (isModB
        ? `MODÜL B AKTİF YAY (${MODB_LEG1_LOOKBACK}m/${MODB_COIL_LEN}m)`
        : `MODÜL A İKİZ DÖNÜŞ (${V7_LEG1_LOOKBACK}m/${V7_REC_LOOKBACK}m)`);

    const dirLabel = isModC
      ? (isBuy ? '🟢 TREND SALINIM LONG (BUY)' : '🔴 TREND SALINIM SHORT (SELL)')
      : (isModB
        ? (isBuy ? '🟢 YÜKSEK DİP YAY LONG (BUY)' : '🔴 DÜŞÜK TEPE YAY SHORT (SELL)')
        : (isBuy ? '🟢 DİP TEYİT LONG (BUY)' : '🔴 TEPE TEYİT SHORT (SELL)'));

    const expectedWinUsd = (triggeredSignal.tpDist * LOT_SIZE * 100).toFixed(0);
    const expectedSlUsd = (triggeredSignal.slDist * LOT_SIZE * 100).toFixed(0);

    const entryMsg =
      `🏆 <b>XAUUSD (GOLD) | ${titleTag}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${dirLabel}\n` +
      `📐 <b>120m Dalga / 2.Ayak Ucu:</b> <code>$${triggeredSignal.waveRange.toFixed(2)}</code> | Uç: <code>$${triggeredSignal.refExtreme.toFixed(2)}</code>\n` +
      `🛡️ <b>Kalkan (${triggeredSignal.brakeLabel}):</b> <code>$${triggeredSignal.brakeEma.toFixed(2)}</code> Onaylandı\n` +
      `📉 <b>RSI(14) Güçlenmesi:</b> 1.Ayak <code>${triggeredSignal.rsiLeg1}</code> ➔ 2.Ayak <code>${triggeredSignal.rsiLeg2}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${triggeredSignal.entry.toFixed(2)}</code>\n` +
      `🎯 <b>Sabit Tek TP (+$${triggeredSignal.tpDist.toFixed(2)}):</b> <code>$${triggeredSignal.tp.toFixed(2)}</code> (+$${expectedWinUsd})\n` +
      `🛑 <b>Sıkı Dip/Tepe SL (-$${triggeredSignal.slDist.toFixed(2)}):</b> <code>$${triggeredSignal.sl.toFixed(2)}</code> (-$${expectedSlUsd})\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot işledi; sabit +$11 TP / -$6 SL devrede!</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "XM_TRIPLE_ENGINE_V7_8_6_TP11_SYNC",
      signal: triggeredSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
