export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 PARAMETRELERİ (V7.4 PRO MERDİVEN KORUMALI)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";
    const LOT_SIZE = 0.50;                        // CANLI LOT: 0.50 LOT SABİT (+$30 TP = +$1.500)
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. CANLI XM SPREAD ($0.80)

    // V7.4 PRO ÇEKİRDEK PARAMETRELERİ (45m / 5m İKİZ + 10m BOYUN + MERDİVEN FRENİ)
    const V7_MIN_WAVE = 8.00;                     // SON 120 DK MİN. DALGA BÜYÜKLÜĞÜ ($8.00 ONS)
    const V7_LEG1_LOOKBACK = 45;                  // 1. AYAK HAFIZA PENCERESİ (45 DK)
    const V7_REC_LOOKBACK = 5;                    // 2. AYAK TEST PENCERESİ (SON 5 MUM)
    const V7_STRUCT_LOOKBACK = 10;                // 10 MUMLUK GERÇEK BOYUN ÇİZGİSİ KIRILIMI
    const V7_RSI_LOW_EXTREME = 28.0;              // 1. AYAK AŞIRI SATIM RSI(14) EŞİĞİ (<= 28)
    const V7_RSI_HIGH_EXTREME = 72.0;             // 1. AYAK AŞIRI ALIM RSI(14) EŞİĞİ (>= 72)
    const V7_MIN_RSI_DIV = 3.0;                   // 2. AYAK MİN. NET RSI UYUMSUZLUK FARKI (+3 PUAN)
    const V7_PAIR_TOLERANCE = 1.50;               // İKİZ TEPE / DİP YAKINLIK PAYI ($1.50 ONS)
    const V7_MAX_SWEEP_UNDERCUT = 1.00;           // YENİ ÇÖKÜŞÜ ENGELLEYEN MAKS. İĞNE PAYI ($1.00)
    const V7_EMA_BRAKE_PERIOD = 20;               // ŞELALE FRENİ: EMA 20
    const V7_EMA_MID_PERIOD = 50;                 // MERDİVEN FRENİ & YÖN KİLİDİ: EMA 50
    const V7_EMA_MACRO_PERIOD = 200;              // MAKRO TREND ORTALAMASI: EMA 200
    const V7_STAIR_SLOPE_30M = 2.50;              // SON 30 DK EMA 200 MERDİVEN EĞİM EŞİĞİ ($2.50 ONS)
    const V7_MAX_EMA_SLOPE_10M = 3.50;            // SON 10 DK DİK ŞELALE EĞİM LİMİTİ ($3.50)
    const V7_MIN_CONFIRM_BODY = 0.60;             // TEYİT MUMU MİN. DOLU GÖVDE ($0.60 ONS)
    const V7_MAX_CONFIRM_BODY = 3.50;             // TEPEDEN DEV MUM KOVALAMA ENGELİ (MAKS. $3.50)

    // MERDİVEN BASAMAK DESTEĞİ (TREND İÇİ EMA 50 TABAN KALKIŞI)
    const STAIR_STEP_ENABLED = true;              // MERDİVEN BASAMAK AVCISI AKTİF
    const STAIR_MIN_MACRO_GAP = 12.00;            // FİYAT - EMA 200 MİN. MERDİVEN AÇIKLIĞI ($12.00)
    const STAIR_MIN_IMPULSE_45M = 14.00;          // SON 45 DK MİN. ÖN DİREK DALGASI ($14.00)
    const STAIR_MAX_BOX_HEIGHT = 6.50;            // SON 8 MUM MAKS. BASAMAK KUTU YÜKSEKLİĞİ ($6.50)

    // V7.4 PRO HEDEF, STOP & KADEMELİ KÂR KİLİDİ (+$9 BAŞABAŞ + +$15->+$5 + +$22->+$15)
    const V7_TP_DOLLAR = 30.00;                   // ANA DÖNÜŞ HEDEFİ (+$30.00 ONS = +$1.500 @ 0.50 LOT)
    const V7_SL_DOLLAR = 6.00;                    // SIKI DİP/TEPE STOPU (-$6.00 ONS = -$300 @ 0.50 LOT)
    const V7_STEP_LOCKS = [[9.0, 0.5], [15.0, 5.0], [22.0, 15.0]];
    const MAX_HOLD_MINUTES = 45;                  // 45 DK İÇİNDE TP/SL OLMAZSA PİYASA FİYATINDAN KAPAT
    const LIVE_TICK_TOLERANCE = 0.25;             // MUM KAPANIŞINDAN SONRAKİ ANLIK 25 SENTLİK TİTREME PAYI

    const SIGNAL_COOLDOWN_MS = 10 * 60 * 1000;    // SİNYALLER ARASI 10 DK SOĞUMA
    const DOUBLE_SL_COOLDOWN_MS = 30 * 60 * 1000; // ÜST ÜSTE 2 GERÇEK SL SONRASI 30 DK MOLA
    const MAX_WINDOW_GAP_MS = 35 * 60 * 1000;     // AÇILIŞ GAP MUMU KORUMASI (20 TAZE MUM)
    const MAX_FEED_STALE_MS = 35 * 1000;          // XM VERİSİ 35 SN'DEN ESKİYSE BEKLE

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
    // 1. GECE 00:00 GÜNLÜK ÖZET RAPORU (TP + KİLİT + SL + 45DK SÜRE DAHİL)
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
        let timeExitCount = 0;
        let openCount = 0;
        let totalDollarMove = 0;
        let totalNetUsd = 0;

        for (const s of daySignals) {
          const sigLot = s.lotSize || LOT_SIZE;
          const move = Number(s.realizedDollar || 0);
          const usdVal = s.realizedUsd !== undefined ? Number(s.realizedUsd) : (move * sigLot * 100);

          if (s.status === 'TP_HIT') {
            tpCount++;
            totalDollarMove += move;
            totalNetUsd += usdVal;
          } else if (s.status === 'SL_HIT') {
            slCount++;
            totalDollarMove += move;
            totalNetUsd += usdVal;
          } else if (s.status === 'TIME_EXIT') {
            timeExitCount++;
            totalDollarMove += move;
            totalNetUsd += usdVal;
          } else if (s.status === 'OPEN') {
            openCount++;
          }
        }

        const totalClosed = tpCount + slCount + timeExitCount;
        const winCountAll = daySignals.filter(s => (s.status === 'TP_HIT' || s.status === 'TIME_EXIT') && Number(s.realizedDollar || 0) >= 0).length;
        const winRate = totalClosed > 0 ? Math.round((winCountAll / totalClosed) * 100) : 0;
        const signPrefix = totalDollarMove >= 0 ? "+" : "";

        const summaryMsg =
          `📊 <b>GÜNLÜK XAUUSD SİNYAL ÖZETİ (${reportDateKey})</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `📌 <b>Toplam İşlenen Sinyal:</b> ${daySignals.length} Adet\n` +
          `🎯 <b>Kârlı / Kilit Kapanışı:</b> ${tpCount} Adet\n` +
          `⏱️ <b>45 Dk Süre Kapanışı:</b> ${timeExitCount} Adet\n` +
          `🛑 <b>Stop-Loss (SL):</b> ${slCount} Adet\n` +
          `⏳ <b>Açık Kalan:</b> ${openCount} Adet\n` +
          `📈 <b>Pozitif Kapanış Oranı:</b> %${winRate}\n` +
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
    // 2. CANLI XM GLOBAL MT5 MUM VE SİNYAL DURUMU OKUMA (PARALEL TEK SEFER)
    // =========================================================================
    const [feedRes, gsRes, lsRes, lbRes] = await Promise.all([
      fetch(`${FIREBASE_BASE_URL}/mt5_live_feed.json`),
      fetch(`${FIREBASE_BASE_URL}/gold_signals.json`),
      fetch(`${FIREBASE_BASE_URL}/last_gold_signal_ts.json`),
      fetch(`${FIREBASE_BASE_URL}/last_scanned_closed_bar_ts.json`)
    ]);

    const feed = await feedRes.json();
    if (!feed || !Array.isArray(feed.candles) || feed.candles.length < 210) {
      return res.status(200).json({ status: "WAITING_XM_MT5_FEED" });
    }

    const ageMs = Date.now() - (feed.updatedAt || 0);
    if (ageMs > MAX_FEED_STALE_MS) {
      return res.status(200).json({ status: "STALE_XM_MT5_FEED", ageSec: Math.round(ageMs / 1000) });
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
    const spread = parseFloat((ask - bid).toFixed(2));
    const goldData = {
      bid,
      ask,
      spread,
      candles,
      source: `XM_MT5:${feed.server || "XMGlobal"}`
    };

    const goldSignals = (await gsRes.json()) || {};
    const lastSignalTimestamp = Number(await lsRes.json()) || 0;
    const lastScannedBarTs = Number(await lbRes.json()) || 0;

    // =========================================================================
    // MODÜL 1: AÇIK POZİSYON KONTROLÜ (TP / KADEMELİ KİLİT / SL / 45 DK SÜRE)
    // =========================================================================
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
      const closeCheckPrice = isBuy ? goldData.bid : goldData.ask;
      const diffDollar = isBuy ? (closeCheckPrice - entryRef) : (entryRef - closeCheckPrice);

      const activeSlPrice = Number(sig.mt5SlPrice || sig.sl);
      const targetTp = Number(sig.tpDist || Math.abs(sig.tp - sig.entry));
      const maxHoldMs = Number(sig.maxHoldMinutes || MAX_HOLD_MINUTES) * 60 * 1000;
      const openElapsedMs = Date.now() - Number(sig.mt5OpenedAt || sig.createdAt || Date.now());

      const currentSlHit = isBuy ? (goldData.bid <= activeSlPrice - 0.35) : (goldData.ask >= activeSlPrice + 0.35);
      const isClosedOnMt5 = sig.mt5Closed === true;
      const isTimeExitOnMt5 = (sig.mt5CloseReason === 'TIME_LIMIT_45M') || (!isExecutedOnMt5 && openElapsedMs >= maxHoldMs) || (isExecutedOnMt5 && openElapsedMs >= maxHoldMs + 20000);

      const realizedMove = isClosedOnMt5 && sig.mt5RealizedDollar !== undefined
        ? Number(sig.mt5RealizedDollar)
        : diffDollar;
      const finalExitPrice = isClosedOnMt5 && sig.mt5ClosePrice
        ? Number(sig.mt5ClosePrice)
        : closeCheckPrice;

      // A) 45 DAKİKA SÜRE DOLUMU KAPANIŞI
      if ((isClosedOnMt5 && sig.mt5CloseReason === 'TIME_LIMIT_45M') || (!isClosedOnMt5 && isTimeExitOnMt5)) {
        const closedAtNow = Date.now();
        const cleanRealized = parseFloat(realizedMove.toFixed(2));
        const usedLot = sig.lotSize || LOT_SIZE;
        const rawUsd = sig.mt5ProfitUsd !== undefined
          ? Number(sig.mt5ProfitUsd)
          : (cleanRealized * usedLot * 100);
        const signMove = cleanRealized >= 0 ? "+" : "-";
        const signUsd = rawUsd >= 0 ? "+$" : "-$";
        const holdMin = Number(sig.maxHoldMinutes || MAX_HOLD_MINUTES);

        const timeMsg =
          `⏱️ <b>XAUUSD (GOLD) | ${holdMin} DK SÜRE DOLUMU KAPANIŞI</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || 'V7_4_PRO'})\n` +
          `💵 <b>XM Giriş:</b> <code>$${entryRef.toFixed(2)}</code> | <b>Çıkış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
          `💰 <b>Sonuç:</b> <b>${signMove}$${Math.abs(cleanRealized).toFixed(2)} Ons</b> (${usedLot.toFixed(2)} Lot: <b>${signUsd}${Math.abs(rawUsd).toFixed(2)}</b>)`;

        await sendTelegramAlert(timeMsg);
        await patchFirebaseSignal(sigKey, {
          status: 'TIME_EXIT',
          forceCloseReason: 'TIME_LIMIT_45M',
          exitPrice: finalExitPrice,
          closedAt: closedAtNow,
          realizedDollar: cleanRealized,
          realizedUsd: parseFloat(rawUsd.toFixed(2))
        });
        sig.status = 'TIME_EXIT';
        openCount--;
        continue;
      }

      const fallbackTpHit = !isExecutedOnMt5 ? (diffDollar >= targetTp) : (diffDollar >= targetTp + 0.35);
      const fallbackSlHit = !isExecutedOnMt5 ? (isBuy ? goldData.bid <= activeSlPrice : goldData.ask >= activeSlPrice) : currentSlHit;

      // B) TAM TP VEYA KADEMELİ KÂR KİLİDİ KAPANIŞI
      if ((isClosedOnMt5 && realizedMove >= -0.05) || (fallbackTpHit && realizedMove >= 0) || (fallbackSlHit && realizedMove >= 0)) {
        const closedAtNow = Date.now();
        const cleanRealized = parseFloat(realizedMove.toFixed(2));
        const usedLot = sig.lotSize || LOT_SIZE;
        const rawUsd = sig.mt5ProfitUsd !== undefined
          ? Number(sig.mt5ProfitUsd)
          : (cleanRealized * usedLot * 100);

        let tpLabel = "TAM DÖNÜŞ HEDEFİ (TP +$30) GELDİ 🚀";
        if (cleanRealized < targetTp - 0.80) {
          tpLabel = "TAKİP EDEN KÂR KİLİDİ KAPANDI 🎯";
        }

        const tpMsg =
          `🎯 <b>XAUUSD (GOLD) | ${tpLabel}</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || 'V7_4_PRO'})\n` +
          `💵 <b>XM Giriş:</b> <code>$${entryRef.toFixed(2)}</code> | <b>Çıkış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
          `💰 <b>Sonuç:</b> <b>+${cleanRealized.toFixed(2)}$ Ons</b> (${usedLot.toFixed(2)} Lot: <b>+$${rawUsd.toFixed(2)}</b>)`;

        await sendTelegramAlert(tpMsg);
        await patchFirebaseSignal(sigKey, {
          status: 'TP_HIT',
          exitPrice: finalExitPrice,
          closedAt: closedAtNow,
          realizedDollar: cleanRealized,
          realizedUsd: parseFloat(rawUsd.toFixed(2))
        });
        sig.status = 'TP_HIT';
        openCount--;
        continue;
      }

      // C) GERÇEK STOP-LOSS VEYA MANUEL ZARAR KAPANIŞI
      if ((isClosedOnMt5 && realizedMove < -0.05) || (fallbackSlHit && realizedMove < -0.05)) {
        const closedAtNow = Date.now();
        const cleanRealized = parseFloat(realizedMove.toFixed(2));
        const usedLot = sig.lotSize || LOT_SIZE;
        const rawUsd = sig.mt5ProfitUsd !== undefined
          ? Number(sig.mt5ProfitUsd)
          : (cleanRealized * usedLot * 100);
        const targetSlDist = Number(sig.slDist || V7_SL_DOLLAR);
        const isFullSl = Math.abs(cleanRealized) >= (targetSlDist - 1.20);
        const finalStatus = isFullSl ? 'SL_HIT' : 'TIME_EXIT';

        const slTitle = isFullSl ? "SIKI STOP KAPANIŞI" : "MANUEL / KISMİ ZARAR KAPANIŞI";
        const slMsg =
          `🛑 <b>XAUUSD (GOLD) | ${slTitle}</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || 'V7_4_PRO'})\n` +
          `💵 <b>XM Giriş:</b> <code>$${entryRef.toFixed(2)}</code> | <b>Çıkış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
          `💸 <b>Zarar:</b> <b>-$${Math.abs(cleanRealized).toFixed(2)} Ons</b> (${usedLot.toFixed(2)} Lot: <b>-$${Math.abs(rawUsd).toFixed(2)}</b>)`;

        await sendTelegramAlert(slMsg);
        await patchFirebaseSignal(sigKey, {
          status: finalStatus,
          exitPrice: finalExitPrice,
          closedAt: closedAtNow,
          realizedDollar: cleanRealized,
          realizedUsd: parseFloat(rawUsd.toFixed(2))
        });
        sig.status = finalStatus;
        openCount--;
      }
    }

    if (openCount > 0) {
      return res.status(200).json({
        status: "TRACKING_XM_MT5_POSITION",
        bid: goldData.bid,
        ask: goldData.ask,
        lotSize: LOT_SIZE,
        maxHoldMinutes: MAX_HOLD_MINUTES,
        mode: "XM_V7_4_PRO_GUARDED"
      });
    }

    // =========================================================================
    // MODÜL 2: V7.4 PRO DİP/TEPE + MERDİVEN KORUMASI TARAMA MOTORU
    // =========================================================================
    if (dayOfWeek === 5 && hourDec >= 22.5) {
      return res.status(200).json({ status: "FRIDAY_CLOSE_LOCK", mode: "XM_V7_4_PRO_GUARDED" });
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
        mode: "XM_V7_4_PRO_GUARDED"
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({ status: "COOLDOWN", mode: "XM_V7_4_PRO_GUARDED" });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        mode: "XM_V7_4_PRO_GUARDED"
      });
    }

    const currentCandle = candles[candles.length - 1];
    const windowSpanMs = currentCandle.time - candles[candles.length - 21].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({ status: "MARKET_OPEN_WARMUP", mode: "XM_V7_4_PRO_GUARDED" });
    }

    const closedCandles = candles.slice(0, candles.length - 1);
    const L = closedCandles.length - 1;
    if (L < 200) {
      return res.status(200).json({ status: "INSUFFICIENT_HISTORY", mode: "XM_V7_4_PRO_GUARDED" });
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

    // MERDİVEN REJİMİ & AKILLI EMA 50 FRENİ (2 ARALIK MERDİVEN STOPLARINI ÖNLER)
    const bullStaircase = (ema20Now > ema50Now) && (ema50Now > ema200Now) && (ema200Slope30m >= V7_STAIR_SLOPE_30M);
    const bearStaircase = (ema20Now < ema50Now) && (ema50Now < ema200Now) && (ema200Slope30m <= -V7_STAIR_SLOPE_30M);

    const reqLongBrakeEma = bearStaircase ? ema50Now : ema20Now;
    const reqShortBrakeEma = bullStaircase ? ema50Now : ema20Now;

    // SL SONRASI AYNI YÖN KİLİDİ (FİYAT EMA 50'Yİ KARŞI TARAFA GEÇENE KADAR BEKLER)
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

    // 1. AYAK (45m) & 2. AYAK (5m) & BOYUN ÇİZGİSİ (10m)
    const prev40Candles = closedCandles.slice(L - V7_LEG1_LOOKBACK, L - V7_REC_LOOKBACK);
    const prev40Rsi = rsi14Arr.slice(L - V7_LEG1_LOOKBACK, L - V7_REC_LOOKBACK);
    const prevDipLow = Math.min(...prev40Candles.map(c => c.low));
    const prevDipRsi = Math.min(...prev40Rsi);
    const prevTopHigh = Math.max(...prev40Candles.map(c => c.high));
    const prevTopRsi = Math.max(...prev40Rsi);

    const rec5Candles = closedCandles.slice(-V7_REC_LOOKBACK);
    const rec5Rsi = rsi14Arr.slice(-V7_REC_LOOKBACK);
    const recLow = Math.min(...rec5Candles.map(c => c.low));
    const recRsiL = Math.min(...rec5Rsi);
    const recHigh = Math.max(...rec5Candles.map(c => c.high));
    const recRsiH = Math.max(...rec5Rsi);

    const structCandles = closedCandles.slice(L - V7_STRUCT_LOOKBACK, L);
    const hhStruct = Math.max(...structCandles.map(c => c.high));
    const llStruct = Math.min(...structCandles.map(c => c.low));

    const validBodyRange = (bodySize >= V7_MIN_CONFIRM_BODY) && (bodySize <= V7_MAX_CONFIRM_BODY);

    // ANA V7.4 PRO DİP TEYİT LONG
    const noWaterfallCrash = (c1.close > reqLongBrakeEma) && (ema20Slope10m > -V7_MAX_EMA_SLOPE_10M);
    const dipConfirmed =
      (c1.time > lastScannedBarTs) &&
      !buyDirLockedBySl &&
      (waveRange >= V7_MIN_WAVE) &&
      (prevDipRsi <= V7_RSI_LOW_EXTREME) &&
      (recLow <= prevDipLow + V7_PAIR_TOLERANCE) &&
      (recLow >= prevDipLow - V7_MAX_SWEEP_UNDERCUT) &&
      (recRsiL >= prevDipRsi + V7_MIN_RSI_DIV) &&
      (rsi14Arr[L] >= 42.0) &&
      (c1.close > c1.open) &&
      validBodyRange &&
      (c1.close > hhStruct) &&
      noWaterfallCrash &&
      (goldData.bid >= reqLongBrakeEma - LIVE_TICK_TOLERANCE);

    // ANA V7.4 PRO TEPE TEYİT SHORT
    const noRocketSpike = (c1.close < reqShortBrakeEma) && (ema20Slope10m < V7_MAX_EMA_SLOPE_10M);
    const topConfirmed =
      (c1.time > lastScannedBarTs) &&
      !dipConfirmed &&
      !sellDirLockedBySl &&
      (waveRange >= V7_MIN_WAVE) &&
      (prevTopRsi >= V7_RSI_HIGH_EXTREME) &&
      (recHigh >= prevTopHigh - V7_PAIR_TOLERANCE) &&
      (recHigh <= prevTopHigh + V7_MAX_SWEEP_UNDERCUT) &&
      (recRsiH <= prevTopRsi - V7_MIN_RSI_DIV) &&
      (rsi14Arr[L] <= 58.0) &&
      (c1.close < c1.open) &&
      validBodyRange &&
      (c1.close < llStruct) &&
      noRocketSpike &&
      (goldData.bid <= reqShortBrakeEma + LIVE_TICK_TOLERANCE);

    // MERDİVEN BASAMAK DESTEĞİ (TREND İÇİNDE EMA 50 TABANINDAN KALKIŞ)
    const slice45 = closedCandles.slice(-45);
    const impWave45 = Math.max(...slice45.map(c => c.high)) - Math.min(...slice45.map(c => c.low));
    const impRsi45 = rsi14Arr.slice(L - 45, L);
    const impMaxRsi45 = Math.max(...impRsi45);
    const impMinRsi45 = Math.min(...impRsi45);

    const step10Candles = closedCandles.slice(-10);
    const step10Rsi = rsi14Arr.slice(-10);
    const stepLow10 = Math.min(...step10Candles.map(c => c.low));
    const stepHigh10 = Math.max(...step10Candles.map(c => c.high));
    const stepMinR10 = Math.min(...step10Rsi);
    const stepMaxR10 = Math.max(...step10Rsi);

    const brk8Candles = closedCandles.slice(L - 8, L);
    const hhBrk8 = Math.max(...brk8Candles.map(c => c.high));
    const llBrk8 = Math.min(...brk8Candles.map(c => c.low));
    const boxHeightL = hhBrk8 - Math.min(c1.low, llBrk8);
    const boxHeightS = Math.max(c1.high, hhBrk8) - llBrk8;

    const stairStepLong =
      STAIR_STEP_ENABLED &&
      (c1.time > lastScannedBarTs) &&
      !dipConfirmed &&
      !topConfirmed &&
      !buyDirLockedBySl &&
      bullStaircase &&
      ((c1.close - ema200Now) >= STAIR_MIN_MACRO_GAP) &&
      (impWave45 >= STAIR_MIN_IMPULSE_45M) &&
      (impMaxRsi45 >= 66.0) &&
      (stepLow10 >= ema50Now) &&
      (stepLow10 <= ema50Now + 1.50) &&
      (boxHeightL <= STAIR_MAX_BOX_HEIGHT) &&
      (stepMinR10 <= 51.0) &&
      (rsi14Arr[L] >= 51.0) &&
      (rsi14Arr[L] <= 68.0) &&
      (c1.close > c1.open) &&
      validBodyRange &&
      (c1.close > hhBrk8) &&
      (c1.close > ema20Now) &&
      (goldData.bid >= ema20Now - LIVE_TICK_TOLERANCE);

    const stairStepShort =
      STAIR_STEP_ENABLED &&
      (c1.time > lastScannedBarTs) &&
      !dipConfirmed &&
      !topConfirmed &&
      !stairStepLong &&
      !sellDirLockedBySl &&
      bearStaircase &&
      ((ema200Now - c1.close) >= STAIR_MIN_MACRO_GAP) &&
      (impWave45 >= STAIR_MIN_IMPULSE_45M) &&
      (impMinRsi45 <= 34.0) &&
      (stepHigh10 <= ema50Now) &&
      (stepHigh10 >= ema50Now - 1.50) &&
      (boxHeightS <= STAIR_MAX_BOX_HEIGHT) &&
      (stepMaxR10 >= 49.0) &&
      (rsi14Arr[L] <= 49.0) &&
      (rsi14Arr[L] >= 32.0) &&
      (c1.close < c1.open) &&
      validBodyRange &&
      (c1.close < llBrk8) &&
      (c1.close < ema20Now) &&
      (goldData.bid <= ema20Now + LIVE_TICK_TOLERANCE);

    if (c1.time > lastScannedBarTs) {
      await fetch(`${FIREBASE_BASE_URL}/last_scanned_closed_bar_ts.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(c1.time)
      });
    }

    const anyLong = dipConfirmed || stairStepLong;
    const anyShort = !anyLong && (topConfirmed || stairStepShort);

    if (!anyLong && !anyShort) {
      return res.status(200).json({
        status: "SCANNING_V7_4_PRO_GUARDED",
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        lotSize: LOT_SIZE,
        tpDollar: V7_TP_DOLLAR,
        slDollar: V7_SL_DOLLAR,
        lastClosedBarTime: c1.time,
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
        mode: "XM_V7_4_PRO_GUARDED"
      });
    }

    // =========================================================================
    // MODÜL 3: SİNYALİ KAYDET, TELEGRAM'A AT VE DOĞRUDAN VPS'E DÖNDÜR
    // =========================================================================
    const isBuy = anyLong;
    const isStairStep = isBuy ? stairStepLong : stairStepShort;
    const entry = isBuy ? goldData.ask : goldData.bid;

    const activeBrakeVal = isStairStep ? ema20Now : (isBuy ? reqLongBrakeEma : reqShortBrakeEma);
    const brakeLabel = isStairStep
      ? "EMA50 Taban & 8m Basamak Kırılımı"
      : ((isBuy && bearStaircase) || (!isBuy && bullStaircase)
        ? `EMA50 Merdiven Freni & ${V7_STRUCT_LOOKBACK}m Boyun`
        : `EMA20 & ${V7_STRUCT_LOOKBACK}m Boyun`);

    const setupType = isStairStep
      ? (isBuy ? "V7_4_MERDIVEN_LONG" : "V7_4_MERDIVEN_SHORT")
      : (isBuy ? "V7_4_DIP_LONG" : "V7_4_TEPE_SHORT");

    const rsiL1 = isStairStep ? (isBuy ? impMaxRsi45 : impMinRsi45) : (isBuy ? prevDipRsi : prevTopRsi);
    const rsiL2 = isStairStep ? rsi14Arr[L] : (isBuy ? recRsiL : recRsiH);
    const refExt = isStairStep ? (isBuy ? stepLow10 : stepHigh10) : (isBuy ? recLow : recHigh);

    const newSignal = {
      id: `gold_${Date.now()}`,
      symbol: MT5_SYMBOL,
      source: goldData.source,
      engineModule: isStairStep ? "V7_4_STAIR_STEP" : "V7_4_CORE_REV",
      setupType,
      direction: isBuy ? "BUY" : "SELL",
      lotSize: LOT_SIZE,
      entry: parseFloat(entry.toFixed(2)),
      tpDist: V7_TP_DOLLAR,
      slDist: V7_SL_DOLLAR,
      tp: parseFloat((isBuy ? entry + V7_TP_DOLLAR : entry - V7_TP_DOLLAR).toFixed(2)),
      sl: parseFloat((isBuy ? entry - V7_SL_DOLLAR : entry + V7_SL_DOLLAR).toFixed(2)),
      stepLocks: V7_STEP_LOCKS,
      maxHoldMinutes: MAX_HOLD_MINUTES,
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
    };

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

    const titleTag = isStairStep
      ? "MERDİVEN BASAMAK DEVAM (V7.4 PRO)"
      : "MERDİVEN KORUMALI DİP & TEPE (V7.4 PRO)";

    const dirLabel = isStairStep
      ? (isBuy ? '🟢 MERDİVEN BASAMAK LONG (BUY)' : '🔴 MERDİVEN BASAMAK SHORT (SELL)')
      : (isBuy ? '🟢 DİP TEYİT LONG (BUY)' : '🔴 TEPE TEYİT SHORT (SELL)');

    const expectedWinUsd = (newSignal.tpDist * LOT_SIZE * 100).toFixed(0);
    const expectedSlUsd = (newSignal.slDist * LOT_SIZE * 100).toFixed(0);

    const entryMsg =
      `🏆 <b>XAUUSD (GOLD) | ${titleTag}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${dirLabel}\n` +
      `📐 <b>120m Dalga / Uç:</b> <code>$${newSignal.waveRange.toFixed(2)}</code> | Uç: <code>$${newSignal.refExtreme.toFixed(2)}</code>\n` +
      `🛡️ <b>Kalkan (${newSignal.brakeLabel}):</b> <code>$${newSignal.brakeEma.toFixed(2)}</code> Onaylandı\n` +
      `📉 <b>RSI(14) İzleme:</b> 1.Ayak <code>${newSignal.rsiLeg1}</code> ➔ 2.Ayak <code>${newSignal.rsiLeg2}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code>\n` +
      `🎯 <b>Ana Hedef TP (+$${newSignal.tpDist.toFixed(2)}):</b> <code>$${newSignal.tp.toFixed(2)}</code> (+$${expectedWinUsd})\n` +
      `🛑 <b>Sıkı Dip/Tepe SL (-$${newSignal.slDist.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code> (-$${expectedSlUsd})\n` +
      `🔒 <b>Takip Eden Stop:</b> <code>+$9➔+$0.5 | +$15➔+$5 | +$22➔+$15</code>\n` +
      `⏱️ <b>Azami Süre Kilidi:</b> <code>${MAX_HOLD_MINUTES} Dakika</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot işledi; 0.5 sn yerel takip devrede!</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "XM_V7_4_PRO_GUARDED",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
