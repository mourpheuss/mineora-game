export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 PARAMETRELERİ (V6.1 DIRECT BE)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";
    const LOT_SIZE = 0.05;                        // 0.05 LOT SABİT
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. CANLI XM SPREAD ($0.80)

    // MOTOR 1: VOL_BREAK (AKTİF VOLATİLİTE KIRILIM + DOĞRUDAN MT5 STEP-LOCK)
    const VB_LOOKBACK = 40;                       // 40 DK TAVAN/TABAN KIRILIMI
    const VB_MIN_ATR60 = 2.00;                    // EN AZ $2.00 SAATLİK ATR ŞARTI
    const VB_MIN_VOL_RATIO = 1.15;                // ATR14 / ATR120 >= 1.15 VOLATİLİTE PATLAMASI
    const VB_MIN_BODY = 1.10;                     // EN AZ $1.10 NET KIRILIM GÖVDESİ
    const VB_TP_DOLLAR = 16.00;                   // ANA HEDEF TP (+$16.00 ONS)
    const VB_SL_DOLLAR = 9.00;                    // İLK STOP-LOSS (-$9.00 ONS)

    // MOTOR 2: RANGE_REV (SAKİN SEANS 60M KANAL ±2.2 STD DÖNÜŞ + GİRİŞE ÇEKME)
    const MR_Z_THRESHOLD = 2.20;                  // 60 DK KANAL ±2.2 STD TAŞMA ŞARTI
    const MR_MIN_STD60 = 1.50;                    // MİN. KANAL STANDART SAPMASI
    const MR_MAX_STD60 = 5.50;                    // AŞIRI ŞOK KALKANI
    const MR_MAX_MACRO_GAP = 15.00;               // |EMA60 - EMA200| <= $15.00
    const MR_TP_DOLLAR = 6.00;                    // KANAL İÇİ HEDEF (+$6.00 ONS)
    const MR_SL_DOLLAR = 10.00;                   // İLK STOP-LOSS (-$10.00 ONS)

    const SIGNAL_COOLDOWN_MS = 12 * 60 * 1000;    // SİNYALLER ARASI 12 DK SOĞUMA
    const DOUBLE_SL_COOLDOWN_MS = 30 * 60 * 1000; // ÜST ÜSTE 2 GERÇEK SL SONRASI SADECE 30 DK MOLA (GÜNÜ KAPATMAZ!)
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

    function calculateEMAArray(arr, period) {
      const out = new Array(arr.length).fill(0);
      if (arr.length === 0) return out;
      const k = 2 / (period + 1);
      out[0] = arr[0];
      for (let i = 1; i < arr.length; i++) {
        out[i] = arr[i] * k + out[i - 1] * (1 - k);
      }
      return out;
    }

    function calculateATR(candles, period) {
      if (candles.length < period + 1) return 0;
      const trs = [];
      for (let i = 1; i < candles.length; i++) {
        const h = candles[i].high;
        const l = candles[i].low;
        const pc = candles[i - 1].close;
        trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
      }
      const slice = trs.slice(-period);
      return slice.reduce((a, b) => a + b, 0) / slice.length;
    }

    function calculateRSI7(closes) {
      if (closes.length < 10) return { prev: 50, curr: 50 };
      let avgGain = 0;
      let avgLoss = 0;
      let prevRsi = 50;
      const alpha = 1 / 7;
      for (let i = 1; i < closes.length; i++) {
        const diff = closes[i] - closes[i - 1];
        const gain = diff > 0 ? diff : 0;
        const loss = diff < 0 ? -diff : 0;
        if (i === 1) {
          avgGain = gain;
          avgLoss = loss;
        } else {
          avgGain = gain * alpha + avgGain * (1 - alpha);
          avgLoss = loss * alpha + avgLoss * (1 - alpha);
        }
        if (i === closes.length - 2) {
          prevRsi = 100 - 100 / (1 + avgGain / Math.max(avgLoss, 1e-6));
        }
      }
      const currRsi = 100 - 100 / (1 + avgGain / Math.max(avgLoss, 1e-6));
      return { prev: prevRsi, curr: currRsi };
    }

    function calculateChannel60(candles) {
      const slice = candles.slice(-60);
      const closes = slice.map(c => c.close);
      const mid = closes.reduce((a, b) => a + b, 0) / closes.length;
      const variance = closes.reduce((a, b) => a + Math.pow(b - mid, 2), 0) / closes.length;
      const std = Math.max(Math.sqrt(variance), 0.30);
      return { mid, std };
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
          `🎯 <b>Kârlı / Başabaş Kapanış:</b> ${tpCount} Adet\n` +
          `🛑 <b>Stop-Loss (SL):</b> ${slCount} Adet\n` +
          `⏳ <b>Açık Kalan:</b> ${openCount} Adet\n` +
          `📈 <b>Kayıpsız Kapanış Oranı:</b> %${winRate}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 <b>Net Ons Hareketi:</b> <b>${signPrefix}$${totalDollarMove.toFixed(2)}</b>\n` +
          `💵 <b>Net Lot Karşılığı (${LOT_SIZE.toFixed(2)} Lot):</b> <b>${totalNetUsd >= 0 ? '+' : ''}$${totalNetUsd.toFixed(2)}</b>`;

        await sendTelegramAlert(summaryMsg);
      }
    }

    if (dayOfWeek === 0 || dayOfWeek === 6) {
      return res.status(200).json({ status: "WEEKEND_CLOSED", message: "Hafta sonu altın piyasası kapalı." });
    }

    const isFridayCloseLock = (dayOfWeek === 5 && hourDec >= 22.5);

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

    const goldData = await fetchXmMt5GoldData();
    if (!goldData) {
      return res.status(200).json({ status: "WAITING_XM_MT5_FEED" });
    }
    if (goldData.stale) {
      return res.status(200).json({ status: "STALE_XM_MT5_FEED", ageSec: goldData.ageSec });
    }

    let goldSignals = {};
    let lastSignalTimestamp = 0;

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

    try {
      const state = await fetchSignalsState();
      goldSignals = state.signals;
      lastSignalTimestamp = state.lastTs;
    } catch (e) {}

    // =========================================================================
    // MODÜL 1: AÇIK POZİSYON VE GİRİŞE ÇEKİLMİŞ STOP / TP TAKİBİ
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

        const targetTp = Number(sig.tpDist || Math.abs(sig.tp - sig.entry));
        const activeSlPrice = Number(sig.mt5SlPrice || sig.sl);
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

        // KÂRLI VEYA GİRİŞE ÇEKİLMİŞ BAŞABAŞ+ KAPANIŞ (realizedMove >= -0.05 SL SAYILMAZ!)
        if ((isClosedOnMt5 && realizedMove >= -0.05) || (fallbackTpHit && realizedMove >= 0) || (fallbackSlHit && realizedMove >= 0)) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          const usedLot = sig.lotSize || LOT_SIZE;
          const estNetUsd = sig.mt5ProfitUsd !== undefined
            ? Number(sig.mt5ProfitUsd).toFixed(2)
            : (cleanRealized * usedLot * 100).toFixed(2);

          let tpLabel = "ANA HEDEF TP GELDİ";
          if (cleanRealized < targetTp - 0.50) {
            tpLabel = cleanRealized <= 1.20 ? "GİRİŞ KORUMASI (BAŞABAŞ+) KAPANDI" : "KADEMELİ KÂR KİLİDİ KAPANDI";
          }

          const tpMsg =
            `🎯 <b>XAUUSD (GOLD) | ${tpLabel}</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 BUY' : '🔴 SELL'} (${sig.setupType || 'HYBRID'})\n` +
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

        // GERÇEK STOP-LOSS KAPANIŞI (realizedMove < -0.05)
        if ((isClosedOnMt5 && realizedMove < -0.05) || (fallbackSlHit && realizedMove < -0.05)) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          const usedLot = sig.lotSize || LOT_SIZE;
          const estLossUsd = sig.mt5ProfitUsd !== undefined
            ? Math.abs(Number(sig.mt5ProfitUsd)).toFixed(2)
            : Math.abs(cleanRealized * usedLot * 100).toFixed(2);

          const slMsg =
            `🛑 <b>XAUUSD (GOLD) | SL KAPANIŞI</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 BUY' : '🔴 SELL'} (${sig.setupType || 'HYBRID'})\n` +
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

    let activeCount = await evaluateOpenGoldSignals(goldData);

    if (activeCount > 0) {
      while ((Date.now() - startTime) < 50000) {
        await new Promise(r => setTimeout(r, 2500));
        const [freshData, freshState] = await Promise.all([
          fetchXmMt5GoldData(),
          fetchSignalsState().catch(() => null)
        ]);
        if (freshState && freshState.signals) goldSignals = freshState.signals;
        if (!freshData || freshData.stale) continue;

        activeCount = await evaluateOpenGoldSignals(freshData);
        if (activeCount === 0) break;
      }

      if (activeCount > 0) {
        return res.status(200).json({
          status: "TRACKING_XM_MT5_POSITION",
          bid: goldData.bid,
          ask: goldData.ask,
          mode: "XM_HYBRID_DIRECT_BE_V6_1"
        });
      }
    }

    // =========================================================================
    // MODÜL 2: V6.1 ÇİFT REJİM MOTORU (GÜNÜ KAPATMAZ, SADECE 2 SL SONRASI 30 DK MOLA)
    // =========================================================================
    if (isFridayCloseLock) {
      return res.status(200).json({ status: "FRIDAY_CLOSE_LOCK", mode: "XM_HYBRID_DIRECT_BE_V6_1" });
    }

    // ÜST ÜSTE 2 GERÇEK SL SONRASI SADECE 30 DAKİKA SOĞUMA (GÜNÜ KAPATMAZ!)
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
      return res.status(200).json({
        status: "DOUBLE_SL_30M_COOLDOWN",
        remainingMinutes: remainMin,
        mode: "XM_HYBRID_DIRECT_BE_V6_1",
        message: `Üst üste 2 SL sonrası 30 dk soğuma aktif (${remainMin} dk kaldı); süre bitince gün içi tarama otomatik devam eder.`
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({ status: "COOLDOWN", mode: "XM_HYBRID_DIRECT_BE_V6_1" });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        mode: "XM_HYBRID_DIRECT_BE_V6_1"
      });
    }

    const candles = goldData.candles;
    const currentCandle = candles[candles.length - 1];
    const windowSpanMs = currentCandle.time - candles[candles.length - 21].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({ status: "MARKET_OPEN_WARMUP", mode: "XM_HYBRID_DIRECT_BE_V6_1" });
    }

    const closedCandles = candles.slice(0, candles.length - 1);
    const c1 = closedCandles[closedCandles.length - 1];
    const c2 = closedCandles[closedCandles.length - 2];
    const closesArr = closedCandles.map(c => c.close);

    const ema20Arr = calculateEMAArray(closesArr, 20);
    const ema60Arr = calculateEMAArray(closesArr, 60);
    const ema200Arr = calculateEMAArray(closesArr, 200);
    const e20 = ema20Arr[ema20Arr.length - 1];
    const e60 = ema60Arr[ema60Arr.length - 1];
    const e200 = ema200Arr[ema200Arr.length - 1];

    const atr14 = calculateATR(closedCandles, 14);
    const atr60 = calculateATR(closedCandles, 60);
    const atr120 = calculateATR(closedCandles, 120);
    const volRatio = atr14 / Math.max(atr120, 0.30);

    const ch60 = calculateChannel60(closedCandles);
    const zLow1 = (c1.low - ch60.mid) / ch60.std;
    const zHigh1 = (c1.high - ch60.mid) / ch60.std;
    const rsi7 = calculateRSI7(closesArr);

    const isVbHours = hourDec >= 8.0 && hourDec <= 20.5;
    const isMrHours = (hourDec >= 11.75 && hourDec < 15.25) || (hourDec >= 19.25 && hourDec < 23.0);

    let newSignal = null;

    // -------------------------------------------------------------------------
    // MOTOR 1: VOL_BREAK (40 DK DONCHIAN VOLATİLİTE KIRILIMI + GİRİŞE ÇEKME & KİLİT)
    // -------------------------------------------------------------------------
    if (isVbHours && atr60 >= VB_MIN_ATR60 && volRatio >= VB_MIN_VOL_RATIO) {
      const donchSlice = closedCandles.slice(-(VB_LOOKBACK + 1), -1);
      const donchHigh = Math.max(...donchSlice.map(c => c.high));
      const donchLow = Math.min(...donchSlice.map(c => c.low));

      const isVbBuy =
        (c1.close > donchHigh) &&
        (c2.close <= donchHigh) &&
        ((c1.close - c1.open) >= VB_MIN_BODY) &&
        (e20 > e60) &&
        (e60 > e200);

      const isVbSell =
        !isVbBuy &&
        (c1.close < donchLow) &&
        (c2.close >= donchLow) &&
        ((c1.open - c1.close) >= VB_MIN_BODY) &&
        (e20 < e60) &&
        (e60 < e200);

      if (isVbBuy || isVbSell) {
        const isBuy = isVbBuy;
        const entry = isBuy ? goldData.ask : goldData.bid;
        newSignal = {
          id: `gold_${Date.now()}`,
          symbol: MT5_SYMBOL,
          source: goldData.source,
          setupType: "VOL_BREAK",
          direction: isBuy ? "BUY" : "SELL",
          lotSize: LOT_SIZE,
          entry: parseFloat(entry.toFixed(2)),
          tpDist: VB_TP_DOLLAR,
          slDist: VB_SL_DOLLAR,
          tp: parseFloat((isBuy ? entry + VB_TP_DOLLAR : entry - VB_TP_DOLLAR).toFixed(2)),
          sl: parseFloat((isBuy ? entry - VB_SL_DOLLAR : entry + VB_SL_DOLLAR).toFixed(2)),
          stepLocks: [[4.2, 0.3], [8.5, 4.5], [12.5, 8.5]],
          level: parseFloat((isBuy ? donchHigh : donchLow).toFixed(2)),
          atr60: parseFloat(atr60.toFixed(2)),
          ema60: parseFloat(e60.toFixed(2)),
          ema200: parseFloat(e200.toFixed(2)),
          status: "OPEN",
          vpsExecuted: false,
          createdAt: Date.now()
        };
      }
    }

    // -------------------------------------------------------------------------
    // MOTOR 2: RANGE_REV (SAKİN SEANS 60M KANAL ±2.2 STD DÖNÜŞÜ + GİRİŞE ÇEKME)
    // -------------------------------------------------------------------------
    const macroGap = Math.abs(e60 - e200);
    if (
      !newSignal &&
      isMrHours &&
      ch60.std >= MR_MIN_STD60 &&
      ch60.std <= MR_MAX_STD60 &&
      macroGap <= MR_MAX_MACRO_GAP
    ) {
      const isMrBuy =
        (zLow1 <= -MR_Z_THRESHOLD) &&
        (c1.close > c1.open) &&
        (rsi7.curr > rsi7.prev);

      const isMrSell =
        !isMrBuy &&
        (zHigh1 >= MR_Z_THRESHOLD) &&
        (c1.close < c1.open) &&
        (rsi7.curr < rsi7.prev);

      if (isMrBuy || isMrSell) {
        const isBuy = isMrBuy;
        const entry = isBuy ? goldData.ask : goldData.bid;
        newSignal = {
          id: `gold_${Date.now()}`,
          symbol: MT5_SYMBOL,
          source: goldData.source,
          setupType: "RANGE_REV",
          direction: isBuy ? "BUY" : "SELL",
          lotSize: LOT_SIZE,
          entry: parseFloat(entry.toFixed(2)),
          tpDist: MR_TP_DOLLAR,
          slDist: MR_SL_DOLLAR,
          tp: parseFloat((isBuy ? entry + MR_TP_DOLLAR : entry - MR_TP_DOLLAR).toFixed(2)),
          sl: parseFloat((isBuy ? entry - MR_SL_DOLLAR : entry + MR_SL_DOLLAR).toFixed(2)),
          stepLocks: [[4.2, 0.3]],
          level: parseFloat(ch60.mid.toFixed(2)),
          atr60: parseFloat(atr60.toFixed(2)),
          ema60: parseFloat(e60.toFixed(2)),
          ema200: parseFloat(e200.toFixed(2)),
          status: "OPEN",
          vpsExecuted: false,
          createdAt: Date.now()
        };
      }
    }

    if (!newSignal) {
      return res.status(200).json({
        status: "SCANNING_XM_MT5_GOLD",
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        lotSize: LOT_SIZE,
        atr60: parseFloat(atr60.toFixed(2)),
        volRatio: parseFloat(volRatio.toFixed(2)),
        channelStd: parseFloat(ch60.std.toFixed(2)),
        activeEngines: `${isVbHours ? 'VOL_BREAK:ON' : 'VOL_BREAK:OFF'} | ${isMrHours ? 'RANGE_REV:ON' : 'RANGE_REV:OFF'}`,
        mode: "XM_HYBRID_DIRECT_BE_V6_1"
      });
    }

    // =========================================================================
    // MODÜL 3: SİNYALİ FIREBASE'E YAZ VE TELEGRAM BİLDİRİMİ GÖNDER
    // =========================================================================
    await Promise.all([
      fetch(`${FIREBASE_BASE_URL}/gold_signals/${newSignal.id}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSignal)
      }),
      fetch(`${FIREBASE_BASE_URL}/last_gold_signal_ts.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Date.now())
      })
    ]);

    const isBuy = newSignal.direction === "BUY";
    const isVb = newSignal.setupType === "VOL_BREAK";

    const entryMsg =
      `🏆 <b>XAUUSD (GOLD) | HYBRID PRO (V6.1)</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 BUY (LONG)' : '🔴 SELL (SHORT)'}\n` +
      `⚙️ <b>Aktif Motor:</b> <code>${isVb ? 'VOL_BREAK (Volatilite Kırılımı)' : 'RANGE_REV (60m Kanal Dönüşü)'}</code>\n` +
      `📊 <b>EMA 60 / 200:</b> <code>$${newSignal.ema60.toFixed(2)}</code> / <code>$${newSignal.ema200.toFixed(2)}</code> (ATR60: $${newSignal.atr60.toFixed(2)})\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code>\n` +
      `🎯 <b>Hedef TP (+$${newSignal.tpDist.toFixed(2)}):</b> <code>$${newSignal.tp.toFixed(2)}</code>\n` +
      `🛑 <b>İlk Stop-Loss (-$${newSignal.slDist.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code>\n` +
      `🔒 <b>Doğrudan MT5 Stop Çekme:</b> <code>${isVb ? '+$4.2->Giriş(+$0.3) | +$8.5->+$4.5 | +$12.5->+$8.5' : '+$4.2 Kârda -> Girişe Çeker (+$0.3)'}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot işledi; yerel MT5 başabaş kilidi 0.5 sn hızla devrede!</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "XM_HYBRID_DIRECT_BE_V6_1",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
