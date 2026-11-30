export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 PARAMETRELERİ (V7.0 SAF DİP/TEPE)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";
    const LOT_SIZE = 0.05;                        // DENEME MODU: 0.05 LOT SABİT
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. CANLI XM SPREAD ($0.80)

    // V7.0 SAF DİP & TEPE TEYİT AVCISI PARAMETRELERİ (EMA 200 YOK!)
    const V7_MIN_WAVE = 8.00;                     // SON 120 DK MİN. DALGA BÜYÜKLÜĞÜ ($8.00 ONS)
    const V7_RSI_LOW_EXTREME = 28.0;              // 1. AYAK AŞIRI SATIM RSI(14) EŞİĞİ (<= 28)
    const V7_RSI_HIGH_EXTREME = 72.0;             // 1. AYAK AŞIRI ALIM RSI(14) EŞİĞİ (>= 72)
    const V7_MIN_RSI_DIV = 2.0;                   // 2. AYAK MİN. RSI UYUMSUZLUK FARKI (+2 PUAN)
    const V7_TP_DOLLAR = 30.00;                   // ANA DÖNÜŞ HEDEFİ (+$30.00 ONS)
    const V7_SL_DOLLAR = 6.00;                    // SIKI DİP/TEPE STOPU (-$6.00 ONS)
    const V7_STEP_LOCKS = [[14.0, 4.0], [19.0, 12.0], [24.0, 18.0]];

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

    // Pine Script ta.rsi(close, 14) ile birebir Wilder RMA dizisi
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
          `🎯 <b>Kârlı Dönüş Kapanışı:</b> ${tpCount} Adet\n` +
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

        // KÂRLI TAM HEDEF VEYA TAKİP EDEN KİLİT KAPANIŞI
        if ((isClosedOnMt5 && realizedMove >= -0.05) || (fallbackTpHit && realizedMove >= 0) || (fallbackSlHit && realizedMove >= 0)) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          const usedLot = sig.lotSize || LOT_SIZE;
          const estNetUsd = sig.mt5ProfitUsd !== undefined
            ? Number(sig.mt5ProfitUsd).toFixed(2)
            : (cleanRealized * usedLot * 100).toFixed(2);

          const tpLabel = cleanRealized >= targetTp - 0.80
            ? "TAM DÖNÜŞ HEDEFİ (TP) GELDİ 🚀"
            : "TAKİP EDEN KÂR KİLİDİ KAPANDI 🎯";

          const tpMsg =
            `🎯 <b>XAUUSD (GOLD) | ${tpLabel}</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 DİP TEYİT LONG' : '🔴 TEPE TEYİT SHORT'} (${sig.setupType || 'V7_REV'})\n` +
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

        // GERÇEK STOP-LOSS KAPANIŞI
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
            `🧭 <b>İşlem:</b> ${isBuy ? '🟢 DİP TEYİT LONG' : '🔴 TEPE TEYİT SHORT'} (${sig.setupType || 'V7_REV'})\n` +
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
          mode: "XM_PURE_REVERSAL_V7_0"
        });
      }
    }

    // =========================================================================
    // MODÜL 2: V7.0 SAF DİP & TEPE TEYİT MOTORU (GECE KORUMALI: 08:00 - 23:00)
    // =========================================================================
    if (isFridayCloseLock) {
      return res.status(200).json({ status: "FRIDAY_CLOSE_LOCK", mode: "XM_PURE_REVERSAL_V7_0" });
    }

    const isActiveHours = (hourDec >= 8.0 && hourDec < 23.0);
    if (!isActiveHours) {
      return res.status(200).json({
        status: "NIGHT_PROTECTION_SLEEP",
        message: "Gece koruması aktif (23:00 - 08:00 kapalı).",
        mode: "XM_PURE_REVERSAL_V7_0"
      });
    }

    // ÜST ÜSTE 2 GERÇEK SL SONRASI 30 DAKİKA SOĞUMA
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
        mode: "XM_PURE_REVERSAL_V7_0"
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({ status: "COOLDOWN", mode: "XM_PURE_REVERSAL_V7_0" });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        mode: "XM_PURE_REVERSAL_V7_0"
      });
    }

    const candles = goldData.candles;
    const currentCandle = candles[candles.length - 1];
    const windowSpanMs = currentCandle.time - candles[candles.length - 21].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({ status: "MARKET_OPEN_WARMUP", mode: "XM_PURE_REVERSAL_V7_0" });
    }

    // Yalnızca tamamen kapanmış mumlar üzerinden sıfır-lookahead hesaplama
    const closedCandles = candles.slice(0, candles.length - 1);
    const L = closedCandles.length - 1; // Pine Script'teki [1] (son kapanmış teyit mumu)
    if (L < 150) {
      return res.status(200).json({ status: "INSUFFICIENT_HISTORY", mode: "XM_PURE_REVERSAL_V7_0" });
    }

    const c1 = closedCandles[L];
    const closesArr = closedCandles.map(c => c.close);
    const rsi14Arr = calculateRSIArray(closesArr, 14);

    // 1) Son 120 dakikalık ana dalga büyüklüğü
    const slice120 = closedCandles.slice(-120);
    const hi120 = Math.max(...slice120.map(c => c.high));
    const lo120 = Math.min(...slice120.map(c => c.low));
    const waveRange = hi120 - lo120;

    // 2) 1. Ayak: 6 ile 45 mum önceki ilk aşırı dip/tepe ve RSI(14) izi (40 mumluk pencere)
    const prev40Candles = closedCandles.slice(L - 45, L - 5);
    const prev40Rsi = rsi14Arr.slice(L - 45, L - 5);
    const prevDipLow = Math.min(...prev40Candles.map(c => c.low));
    const prevDipRsi = Math.min(...prev40Rsi);
    const prevTopHigh = Math.max(...prev40Candles.map(c => c.high));
    const prevTopRsi = Math.max(...prev40Rsi);

    // 3) 2. Ayak: Son 4 kapanmış mumdaki ikili test / likidite süpürmesi ve RSI tükenişi
    const rec4Candles = closedCandles.slice(-4);
    const rec4Rsi = rsi14Arr.slice(-4);
    const recLow = Math.min(...rec4Candles.map(c => c.low));
    const recRsiL = Math.min(...rec4Rsi);
    const recHigh = Math.max(...rec4Candles.map(c => c.high));
    const recRsiH = Math.max(...rec4Rsi);

    // 4) Yapı Kırılımı Teyidi: Teyit mumundan hemen önceki 4 mumun tavan/taban kırılımı
    const struct4Candles = closedCandles.slice(L - 4, L);
    const hh4 = Math.max(...struct4Candles.map(c => c.high));
    const ll4 = Math.min(...struct4Candles.map(c => c.low));

    const dipConfirmed =
      (waveRange >= V7_MIN_WAVE) &&
      (prevDipRsi <= V7_RSI_LOW_EXTREME) &&
      (recLow <= prevDipLow + 1.50) &&
      (recLow >= prevDipLow - 3.00) &&
      (recRsiL > prevDipRsi + V7_MIN_RSI_DIV) &&
      (c1.close > c1.open) &&
      (c1.close > hh4);

    const topConfirmed =
      !dipConfirmed &&
      (waveRange >= V7_MIN_WAVE) &&
      (prevTopRsi >= V7_RSI_HIGH_EXTREME) &&
      (recHigh >= prevTopHigh - 1.50) &&
      (recHigh <= prevTopHigh + 3.00) &&
      (recRsiH < prevTopRsi - V7_MIN_RSI_DIV) &&
      (c1.close < c1.open) &&
      (c1.close < ll4);

    let newSignal = null;

    if (dipConfirmed || topConfirmed) {
      const isBuy = dipConfirmed;
      const entry = isBuy ? goldData.ask : goldData.bid;
      newSignal = {
        id: `gold_${Date.now()}`,
        symbol: MT5_SYMBOL,
        source: goldData.source,
        setupType: isBuy ? "V7_DIP_LONG" : "V7_TEPE_SHORT",
        direction: isBuy ? "BUY" : "SELL",
        lotSize: LOT_SIZE,
        entry: parseFloat(entry.toFixed(2)),
        tpDist: V7_TP_DOLLAR,
        slDist: V7_SL_DOLLAR,
        tp: parseFloat((isBuy ? entry + V7_TP_DOLLAR : entry - V7_TP_DOLLAR).toFixed(2)),
        sl: parseFloat((isBuy ? entry - V7_SL_DOLLAR : entry + V7_SL_DOLLAR).toFixed(2)),
        stepLocks: V7_STEP_LOCKS,
        waveRange: parseFloat(waveRange.toFixed(2)),
        rsiLeg1: parseFloat((isBuy ? prevDipRsi : prevTopRsi).toFixed(1)),
        rsiLeg2: parseFloat((isBuy ? recRsiL : recRsiH).toFixed(1)),
        refExtreme: parseFloat((isBuy ? recLow : recHigh).toFixed(2)),
        status: "OPEN",
        vpsExecuted: false,
        createdAt: Date.now()
      };
    }

    if (!newSignal) {
      return res.status(200).json({
        status: "SCANNING_TOP_BOTTOM_V7",
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        lotSize: LOT_SIZE,
        waveRange120m: parseFloat(waveRange.toFixed(2)),
        rsi14: parseFloat(rsi14Arr[L].toFixed(1)),
        mode: "XM_PURE_REVERSAL_V7_0"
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
      `🏆 <b>XAUUSD (GOLD) | SAF DİP & TEPE TEYİT (V7.0)</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 DİP TEYİT LONG (BUY)' : '🔴 TEPE TEYİT SHORT (SELL)'}\n` +
      `📐 <b>120m Dalga / Dip-Tepe:</b> <code>$${newSignal.waveRange.toFixed(2)}</code> | Uç: <code>$${newSignal.refExtreme.toFixed(2)}</code>\n` +
      `📉 <b>RSI(14) Uyumsuzluğu:</b> 1.Ayak <code>${newSignal.rsiLeg1}</code> ➔ 2.Ayak <code>${newSignal.rsiLeg2}</code> (Teyit Kırılımı Geldi)\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code>\n` +
      `🎯 <b>Ana Dönüş TP (+$${newSignal.tpDist.toFixed(2)}):</b> <code>$${newSignal.tp.toFixed(2)}</code>\n` +
      `🛑 <b>Sıkı Dip/Tepe SL (-$${newSignal.slDist.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code>\n` +
      `🔒 <b>Takip Eden Stop:</b> <code>+$14➔+$4 | +$19➔+$12 | +$24➔+$18</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot (Deneme) işledi; 0.5 sn yerel takip devrede!</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "XM_PURE_REVERSAL_V7_0",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
