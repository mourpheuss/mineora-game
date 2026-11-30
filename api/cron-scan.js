export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 PARAMETRELERİ (83 GİRİŞ + XM 7/24)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";
    const LOT_SIZE = 0.20;                        // CANLI LOT: 0.20 LOT SABİT
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. CANLI XM SPREAD ($0.80)

    // CRON-SCAN 83 GİRİŞ MATEMATİĞİ PARAMETRELERİ (ŞELALE TERSİ ENGELLİ)
    const EMA_PERIOD = 60;                        // EMA 60 TREND YÖNÜ FİLTRESİ
    const MIN_BOX_RANGE = 2.80;                   // SON 13 MUM MİN. KUTU GENİŞLİĞİ ($2.80)
    const SWEEP_OFFSET = 0.32;                    // MİN. LİKİDİTE SÜPÜRME PAYI ($0.32)
    const MIN_WICK_RATIO = 0.50;                  // EN AZ %50 GÜÇLÜ LİKİDİTE FİTİLİ

    // GÜNCEL RİSK & KADEMELİ TAKİP KİLİTLERİ
    const TP_DOLLAR = 30.00;                      // ANA HEDEF (+$30.00 ONS)
    const SL_DOLLAR = 6.00;                       // SIKI STOP (-$6.00 ONS)
    const STEP_LOCKS = [[9.0, 3.0], [14.0, 6.0], [19.0, 12.0], [24.0, 18.0]];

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

    function calculateEMA(data, period = 60) {
      if (!data || data.length === 0) return 0;
      const k = 2 / (period + 1);
      let ema = data[0].close;
      for (let i = 1; i < data.length; i++) {
        ema = data[i].close * k + ema * (1 - k);
      }
      return ema;
    }

    function predictExpectedMove(boxRange, wickPct, isNySession) {
      const baseMove = boxRange * 0.65;
      const wickMult = wickPct >= 65 ? 1.25 : 1.05;
      const trendMult = 1.35;
      const sessionMult = isNySession ? 1.30 : 1.00;
      const expected = baseMove * wickMult * trendMult * sessionMult;
      return parseFloat(Math.max(4.0, expected).toFixed(2));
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
    const isNySession = hourDec >= 15.5 && hourDec <= 19.5;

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
          `🎯 <b>Kârlı Kapanış:</b> ${tpCount} Adet\n` +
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

    const isFridayCloseLock = (dayOfWeek === 5 && hourDec >= 22.5);

    // =========================================================================
    // 2. CANLI XM GLOBAL MT5 MUM VE FİYAT BESLEMESİ
    // =========================================================================
    async function fetchXmMt5GoldData() {
      try {
        const feedRes = await fetch(`${FIREBASE_BASE_URL}/mt5_live_feed.json`);
        const feed = await feedRes.json();

        if (!feed || !Array.isArray(feed.candles) || feed.candles.length < 100) {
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
    // MODÜL 1: AÇIK POZİSYON VE KADEMELİ TAKİP EDEN STOP / TP İZLEME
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

        if ((isClosedOnMt5 && realizedMove >= -0.05) || (fallbackTpHit && realizedMove >= 0) || (fallbackSlHit && realizedMove >= 0)) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          const usedLot = sig.lotSize || LOT_SIZE;
          const estNetUsd = sig.mt5ProfitUsd !== undefined
            ? Number(sig.mt5ProfitUsd).toFixed(2)
            : (cleanRealized * usedLot * 100).toFixed(2);

          const tpLabel = cleanRealized >= targetTp - 0.80
            ? "ANA HEDEF (TP) GELDİ 🚀"
            : "TAKİP EDEN KÂR KİLİDİ KAPANDI 🎯";

          const tpMsg =
            `🎯 <b>XAUUSD (GOLD) | ${tpLabel}</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 EMA60 TREND LONG' : '🔴 EMA60 TREND SHORT'} (${sig.setupType || 'EMA60_SWEEP'})\n` +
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
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 EMA60 TREND LONG' : '🔴 EMA60 TREND SHORT'} (${sig.setupType || 'EMA60_SWEEP'})\n` +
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
          lotSize: LOT_SIZE,
          mode: "XM_EMA60_SWEEP_24H"
        });
      }
    }

    // =========================================================================
    // MODÜL 2: CRON-SCAN 83 GİRİŞ MATEMATİĞİ (EMA 60 TREND + LİKİDİTE SÜPÜRME)
    // =========================================================================
    if (isFridayCloseLock) {
      return res.status(200).json({ status: "FRIDAY_CLOSE_LOCK", mode: "XM_EMA60_SWEEP_24H" });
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
      return res.status(200).json({
        status: "DOUBLE_SL_30M_COOLDOWN",
        remainingMinutes: remainMin,
        mode: "XM_EMA60_SWEEP_24H"
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({ status: "COOLDOWN", mode: "XM_EMA60_SWEEP_24H" });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        mode: "XM_EMA60_SWEEP_24H"
      });
    }

    const candles = goldData.candles;
    const currentCandle = candles[candles.length - 1];
    const windowSpanMs = currentCandle.time - candles[candles.length - 21].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({ status: "MARKET_OPEN_WARMUP", mode: "XM_EMA60_SWEEP_24H" });
    }

    const ema60 = calculateEMA(candles, EMA_PERIOD);
    const sweepCandle = candles[candles.length - 2];
    const pool13m = candles.slice(candles.length - 15, candles.length - 2);

    const microHigh = Math.max(...pool13m.map(c => c.high));
    const microLow = Math.min(...pool13m.map(c => c.low));
    const boxRange = microHigh - microLow;

    if (boxRange < MIN_BOX_RANGE) {
      return res.status(200).json({
        status: "SCANNING_RANGE",
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        lotSize: LOT_SIZE,
        ema60: parseFloat(ema60.toFixed(2)),
        boxRange: parseFloat(boxRange.toFixed(2)),
        mode: "XM_EMA60_SWEEP_24H"
      });
    }

    const candleSpan = sweepCandle.high - sweepCandle.low;
    if (candleSpan <= 0) {
      return res.status(200).json({ status: "FLAT_CANDLE", mode: "XM_EMA60_SWEEP_24H" });
    }

    const lowerWick = Math.min(sweepCandle.open, sweepCandle.close) - sweepCandle.low;
    const upperWick = sweepCandle.high - Math.max(sweepCandle.open, sweepCandle.close);

    let newSignal = null;

    // BUY TETİĞİ — YALNIZCA FİYAT EMA 60 ÜZERİNDEYSE (ŞELALE DÜŞÜŞTE ASLA GİRMEZ)
    const isBuyTrend = goldData.currentPrice > ema60 && sweepCandle.close > ema60;
    const isBuySweep =
      isBuyTrend &&
      (sweepCandle.low <= microLow - SWEEP_OFFSET) &&
      (sweepCandle.close > microLow) &&
      ((lowerWick / candleSpan) >= MIN_WICK_RATIO) &&
      (currentCandle.close >= sweepCandle.close);

    if (isBuySweep) {
      const entry = goldData.ask;
      const wickPct = Math.round((lowerWick / candleSpan) * 100);
      const projectedMove = predictExpectedMove(boxRange, wickPct, isNySession);

      newSignal = {
        id: `gold_${Date.now()}`,
        symbol: MT5_SYMBOL,
        source: goldData.source,
        setupType: "EMA60_SWEEP_LONG",
        direction: "BUY",
        lotSize: LOT_SIZE,
        entry: parseFloat(entry.toFixed(2)),
        tpDist: TP_DOLLAR,
        slDist: SL_DOLLAR,
        tp: parseFloat((entry + TP_DOLLAR).toFixed(2)),
        sl: parseFloat((entry - SL_DOLLAR).toFixed(2)),
        stepLocks: STEP_LOCKS,
        projectedMove,
        projectedTp: parseFloat((entry + projectedMove).toFixed(2)),
        isTrendAligned: true,
        ema60: parseFloat(ema60.toFixed(2)),
        level: parseFloat(microLow.toFixed(2)),
        wick: parseFloat(sweepCandle.low.toFixed(2)),
        wickPct,
        boxRange: parseFloat(boxRange.toFixed(2)),
        status: "OPEN",
        vpsExecuted: false,
        createdAt: Date.now()
      };
    }

    // SELL TETİĞİ — YALNIZCA FİYAT EMA 60 ALTINDAYSA (RALLİDE TERS ŞORT GİRMEZ)
    const isSellTrend = goldData.currentPrice < ema60 && sweepCandle.close < ema60;
    const isSellSweep =
      !newSignal &&
      isSellTrend &&
      (sweepCandle.high >= microHigh + SWEEP_OFFSET) &&
      (sweepCandle.close < microHigh) &&
      ((upperWick / candleSpan) >= MIN_WICK_RATIO) &&
      (currentCandle.close <= sweepCandle.close);

    if (isSellSweep) {
      const entry = goldData.bid;
      const wickPct = Math.round((upperWick / candleSpan) * 100);
      const projectedMove = predictExpectedMove(boxRange, wickPct, isNySession);

      newSignal = {
        id: `gold_${Date.now()}`,
        symbol: MT5_SYMBOL,
        source: goldData.source,
        setupType: "EMA60_SWEEP_SHORT",
        direction: "SELL",
        lotSize: LOT_SIZE,
        entry: parseFloat(entry.toFixed(2)),
        tpDist: TP_DOLLAR,
        slDist: SL_DOLLAR,
        tp: parseFloat((entry - TP_DOLLAR).toFixed(2)),
        sl: parseFloat((entry + SL_DOLLAR).toFixed(2)),
        stepLocks: STEP_LOCKS,
        projectedMove,
        projectedTp: parseFloat((entry - projectedMove).toFixed(2)),
        isTrendAligned: true,
        ema60: parseFloat(ema60.toFixed(2)),
        level: parseFloat(microHigh.toFixed(2)),
        wick: parseFloat(sweepCandle.high.toFixed(2)),
        wickPct,
        boxRange: parseFloat(boxRange.toFixed(2)),
        status: "OPEN",
        vpsExecuted: false,
        createdAt: Date.now()
      };
    }

    if (!newSignal) {
      return res.status(200).json({
        status: "SCANNING_EMA60_SWEEP",
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        lotSize: LOT_SIZE,
        ema60: parseFloat(ema60.toFixed(2)),
        activeTrend: goldData.currentPrice > ema60 ? "BUY_ONLY" : "SELL_ONLY",
        boxRange: parseFloat(boxRange.toFixed(2)),
        microHigh: parseFloat(microHigh.toFixed(2)),
        microLow: parseFloat(microLow.toFixed(2)),
        mode: "XM_EMA60_SWEEP_24H"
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

    const entryMsg =
      `🏆 <b>XAUUSD (GOLD) | EMA 60 TREND & SÜPÜRME (7/24)</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 BUY (LONG)' : '🔴 SELL (SHORT)'}\n` +
      `🧱 <b>Avlanan Seviye:</b> <code>$${newSignal.level.toFixed(2)}</code> (İğne: <code>$${newSignal.wick.toFixed(2)}</code> | %${newSignal.wickPct} Fitil)\n` +
      `📊 <b>EMA 60 Filtresi:</b> <code>$${newSignal.ema60.toFixed(2)}</code> (Yalnızca Trend Yönü)\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code>\n` +
      `🎯 <b>Ana Hedef TP (+$${newSignal.tpDist.toFixed(2)}):</b> <code>$${newSignal.tp.toFixed(2)}</code>\n` +
      `🛑 <b>Sıkı Stop-Loss (-$${newSignal.slDist.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code>\n` +
      `🔒 <b>Takip Eden Stop:</b> <code>+$9➔+$3 | +$14➔+$6 | +$19➔+$12 | +$24➔+$18</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot işledi; 0.5 sn yerel takip devrede!</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "XM_EMA60_SWEEP_24H",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
