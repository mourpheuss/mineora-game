export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 PARAMETRELERİ (3-KATMAN M15+M5->M1)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";
    const LOT_SIZE = 0.50;                        // CANLI LOT: 0.50 LOT SABİT
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. CANLI XM SPREAD ($0.80 - ASYA DAHİL)

    // 3-KATMANLI (M15 PUSULA + M5 KURULUM + M1 SNIPER TETİK) PARAMETRELERİ
    const M1_BREAK_LEN = 5;                       // M1 KISA KUTU KIRILIM PENCERESİ (5 MUM)
    const M1_MIN_BODY = 0.45;                     // M1 TETİK MUMU MİN. DOLU GÖVDE ($0.45)
    const M1_MAX_RSI_LONG = 70.0;                 // M1 LONG MAKS. RSI(14) SINIRI
    const M1_MIN_RSI_SHORT = 30.0;                // M1 SHORT MİN. RSI(14) SINIRI

    const MIN_M5_ATR = 2.00;                      // M5 VOLATİLİTE KORUMASI (ATR >= $2.00)
    const M15_RSI_LOW = 35.0;                     // M15 DİP LİKİDİTE SÜPÜRME RSI EŞİĞİ
    const M15_RSI_HIGH = 65.0;                    // M15 TEPE LİKİDİTE SÜPÜRME RSI EŞİĞİ

    // DİNAMİK M5-ATR STOP & KADEMELİ İZ SÜREN KÂR KİLİDİ
    const TP_DOLLAR = 65.00;                      // MAKSİMUM TREND TP HEDEFİ (+$65.00 ONS)
    const ATR_MULT_SL = 2.20;                     // DİNAMİK M5-ATR STOP ÇARPANI
    const MIN_SL_DOLLAR = 8.00;                   // MİNİMUM STOP-LOSS (-$8.00 ONS)
    const MAX_SL_DOLLAR = 10.00;                  // MAKSİMUM STOP-LOSS (-$10.00 ONS)
    const STEP_LOCKS = [[12.0, 4.0], [20.0, 13.0]];
    const TRAIL_START = 28.00;                    // +$28 KÂRDAN İTİBAREN İZ SÜREN STOP
    const TRAIL_GAP = 11.00;                      // ZİRVEDEN $11 GERİDEN TAKİP MESAFESİ
    const MAX_HOLD_MINUTES = 9999;                // SÜRE ZORLAMASI KAPALI

    const DAILY_CLOSE_LOCK_START = 0.50;          // GECE 00:30 (TR) GÜNLÜK KAPANIŞ KİLİDİ BAŞLANGICI
    const DAILY_CLOSE_LOCK_END = 2.00;            // GECE 02:00 (TR) YENİ GÜN AÇILIŞ SAATİ
    const SIGNAL_COOLDOWN_MS = 20 * 60 * 1000;    // SİNYALLER ARASI 20 DK SOĞUMA
    const DOUBLE_SL_COOLDOWN_MS = 30 * 60 * 1000; // ÜST ÜSTE 2 SL SONRASI 30 DK MOLA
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

    function calculateEMAArray(closes, period) {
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

    function calculateATRArray(bars, period = 14) {
      const n = bars.length;
      const out = new Array(n).fill(0);
      if (n === 0) return out;
      const tr = new Array(n).fill(0);
      tr[0] = bars[0].high - bars[0].low;
      for (let i = 1; i < n; i++) {
        const prevC = bars[i - 1].close;
        tr[i] = Math.max(
          bars[i].high - bars[i].low,
          Math.abs(bars[i].high - prevC),
          Math.abs(bars[i].low - prevC)
        );
      }
      if (n <= period) {
        const avg = tr.reduce((a, b) => a + b, 0) / n;
        return out.fill(avg);
      }
      let atr = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
      for (let i = 0; i < period; i++) out[i] = atr;
      const alpha = 1 / period;
      for (let i = period; i < n; i++) {
        atr = tr[i] * alpha + atr * (1 - alpha);
        out[i] = atr;
      }
      return out;
    }

    function calculateADXArray(bars, period = 14) {
      const n = bars.length;
      const out = new Array(n).fill(20);
      if (n <= period * 2) return out;
      const tr = new Array(n).fill(0);
      const pdm = new Array(n).fill(0);
      const mdm = new Array(n).fill(0);
      for (let i = 1; i < n; i++) {
        const up = bars[i].high - bars[i - 1].high;
        const dn = bars[i - 1].low - bars[i].low;
        pdm[i] = (up > dn && up > 0) ? up : 0;
        mdm[i] = (dn > up && dn > 0) ? dn : 0;
        const prevC = bars[i - 1].close;
        tr[i] = Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - prevC), Math.abs(bars[i].low - prevC));
      }
      const alpha = 1 / period;
      let sTr = tr.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
      let sPdm = pdm.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
      let sMdm = mdm.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
      const dxArr = new Array(n).fill(20);
      for (let i = period + 1; i < n; i++) {
        sTr = tr[i] * alpha + sTr * (1 - alpha);
        sPdm = pdm[i] * alpha + sPdm * (1 - alpha);
        sMdm = mdm[i] * alpha + sMdm * (1 - alpha);
        const pdi = 100 * (sPdm / Math.max(sTr, 1e-9));
        const mdi = 100 * (sMdm / Math.max(sTr, 1e-9));
        dxArr[i] = 100 * Math.abs(pdi - mdi) / Math.max(pdi + mdi, 1e-9);
      }
      let adx = dxArr.slice(period + 1, period * 2 + 1).reduce((a, b) => a + b, 0) / period;
      for (let i = period * 2 + 1; i < n; i++) {
        adx = dxArr[i] * alpha + adx * (1 - alpha);
        out[i] = adx;
      }
      return out;
    }

    // M1 MUMLARINDAN SIFIR REPAINT M5 & M15 MUMLARI ÜRETİR (YALNIZCA TAM KAPANMIŞ PERİYOTLAR)
    function aggregateClosedTFBars(closedM1Bars, tfMinutes) {
      const tfMs = tfMinutes * 60 * 1000;
      const buckets = new Map();
      for (const b of closedM1Bars) {
        const bStart = Math.floor(b.time / tfMs) * tfMs;
        if (!buckets.has(bStart)) {
          buckets.set(bStart, { time: bStart, open: b.open, high: b.high, low: b.low, close: b.close, count: 1 });
        } else {
          const cur = buckets.get(bStart);
          if (b.high > cur.high) cur.high = b.high;
          if (b.low < cur.low) cur.low = b.low;
          cur.close = b.close;
          cur.count += 1;
        }
      }
      const sorted = Array.from(buckets.values()).sort((a, b) => a.time - b.time);
      const lastClosedM1End = closedM1Bars[closedM1Bars.length - 1].time + 60000;
      return sorted.filter(bar => (bar.time + tfMs) <= lastClosedM1End);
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
          const usdVal = s.realizedUsd !== undefined ? Number(s.realizedUsd) : (move * sigLot * 100);

          if (s.status === 'TP_HIT') {
            tpCount++;
            totalDollarMove += move;
            totalNetUsd += usdVal;
          } else if (s.status === 'SL_HIT' || s.status === 'TIME_EXIT') {
            if (move >= 0) tpCount++;
            else slCount++;
            totalDollarMove += move;
            totalNetUsd += usdVal;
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
          `🎯 <b>Kârlı / İz Süren Kapanış:</b> ${tpCount} Adet\n` +
          `🛑 <b>Stop-Loss (SL):</b> ${slCount} Adet\n` +
          `⏳ <b>Açık Kalan:</b> ${openCount} Adet\n` +
          `📈 <b>Başarı Oranı:</b> %${winRate}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 <b>Net Ons Hareketi:</b> <b>${signPrefix}$${totalDollarMove.toFixed(2)}</b>\n` +
          `💵 <b>Net Kasa Karşılığı:</b> <b>${totalNetUsd >= 0 ? '+' : ''}$${totalNetUsd.toFixed(2)}</b>`;

        await sendTelegramAlert(summaryMsg);
      }
    }

    // PAZAR GÜNÜ VE CUMARTESİ (CUMA GECE 00:30 SONRASI DAHİL) PİYASA KAPALI
    if (dayOfWeek === 0 || (dayOfWeek === 6 && hourDec >= DAILY_CLOSE_LOCK_START)) {
      return res.status(200).json({ status: "WEEKEND_CLOSED", message: "Hafta sonu (Cuma 00:30 sonrası) altın piyasası kapalı." });
    }

    // =========================================================================
    // 2. CANLI XM GLOBAL MT5 MUM VE SİNYAL DURUMU OKUMA
    // =========================================================================
    const [feedRes, gsRes, lsRes, lbRes] = await Promise.all([
      fetch(`${FIREBASE_BASE_URL}/mt5_live_feed.json`),
      fetch(`${FIREBASE_BASE_URL}/gold_signals.json`),
      fetch(`${FIREBASE_BASE_URL}/last_gold_signal_ts.json`),
      fetch(`${FIREBASE_BASE_URL}/last_scanned_m5_bar_ts.json`)
    ]);

    const feed = await feedRes.json();
    if (!feed || !Array.isArray(feed.candles) || feed.candles.length < 450) {
      return res.status(200).json({ status: "WAITING_XM_MT5_FEED", count: feed?.candles?.length || 0 });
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
    const lastScannedM5Ts = Number(await lbRes.json()) || 0;

    // =========================================================================
    // MODÜL 1: AÇIK POZİSYON KONTROLÜ (KADEMELİ KİLİT / İZ SÜREN / SL)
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
      const isClosedOnMt5 = sig.mt5Closed === true;

      // MT5'te işlenmiş emirlerde bridge'in resmi kapanış (mt5Closed) kaydını bekler (çift/erken mesaj önlenir)
      if (isExecutedOnMt5 && !isClosedOnMt5) {
        continue;
      }

      const realizedMove = isClosedOnMt5 && sig.mt5RealizedDollar !== undefined
        ? Number(sig.mt5RealizedDollar)
        : diffDollar;
      const finalExitPrice = isClosedOnMt5 && sig.mt5ClosePrice
        ? Number(sig.mt5ClosePrice)
        : closeCheckPrice;

      const fallbackTpHit = !isExecutedOnMt5 && (diffDollar >= targetTp);
      const fallbackSlHit = !isExecutedOnMt5 && (isBuy ? goldData.bid <= activeSlPrice : goldData.ask >= activeSlPrice);

      // KÂRLI / İZ SÜREN / KİLİT KAPANIŞI
      if ((isClosedOnMt5 && realizedMove >= -0.05) || (fallbackTpHit && realizedMove >= 0) || (fallbackSlHit && realizedMove >= 0)) {
        const closedAtNow = Date.now();
        const cleanRealized = parseFloat(realizedMove.toFixed(2));
        const usedLot = sig.lotSize || LOT_SIZE;
        const rawUsd = sig.mt5ProfitUsd !== undefined
          ? Number(sig.mt5ProfitUsd)
          : (cleanRealized * usedLot * 100);

        let tpLabel = "İZ SÜREN / KADEMELİ KÂR KİLİDİ KAPANDI 🎯";
        if (sig.mt5CloseReason === 'FRIDAY_0030_CLOSE') {
          tpLabel = "CUMA 00:30 HAFTA SONU KÂR KAPANIŞI 🎯";
        } else if (cleanRealized >= targetTp - 0.80) {
          tpLabel = "MAKSİMUM TREND HEDEFİ (TP +$65) GELDİ 🚀";
        } else if (cleanRealized >= 16.0) {
          tpLabel = "İZ SÜREN DALGA KÂRI ALINDI 🚀";
        }

        const tpMsg =
          `🎯 <b>XAUUSD (GOLD) | ${tpLabel}</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || '3_KATMAN_M1'})\n` +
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

      // STOP-LOSS / HAFTA SONU KAPANIŞI
      if ((isClosedOnMt5 && realizedMove < -0.05) || (fallbackSlHit && realizedMove < -0.05)) {
        const closedAtNow = Date.now();
        const cleanRealized = parseFloat(realizedMove.toFixed(2));
        const usedLot = sig.lotSize || LOT_SIZE;
        const rawUsd = sig.mt5ProfitUsd !== undefined
          ? Number(sig.mt5ProfitUsd)
          : (cleanRealized * usedLot * 100);
        const targetSlDist = Number(sig.slDist || MAX_SL_DOLLAR);
        const isWeekendExit = sig.mt5CloseReason === 'FRIDAY_0030_CLOSE';
        const isFullSl = !isWeekendExit && (Math.abs(cleanRealized) >= (targetSlDist - 1.50));
        const finalStatus = isFullSl ? 'SL_HIT' : 'TIME_EXIT';

        const slTitle = isWeekendExit
          ? "CUMA 00:30 HAFTA SONU KAPANIŞI"
          : (isFullSl ? "DİNAMİK M5-ATR STOP KAPANIŞI" : "MANUEL / KISMİ ZARAR KAPANIŞI");

        const slMsg =
          `🛑 <b>XAUUSD (GOLD) | ${slTitle}</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || '3_KATMAN_M1'})\n` +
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
        mode: "XM_3_LAYER_M15_M5_M1"
      });
    }

    // =========================================================================
    // MODÜL 2: 3-KATMANLI (M15 PUSULA + M5 KURULUM + M1 SNIPER TETİK) TARAMASI
    // =========================================================================
    // İŞLEM GÜNLERİNDE GECE 00:30 - 02:00 (TR) GÜNLÜK KAPANIŞ / ROLLOVER KİLİDİ
    if (hourDec >= DAILY_CLOSE_LOCK_START && hourDec < DAILY_CLOSE_LOCK_END) {
      return res.status(200).json({
        status: "DAILY_CLOSE_ROLLOVER_LOCK",
        windowTr: "00:30-02:00",
        mode: "XM_3_LAYER_M15_M5_M1"
      });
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
        mode: "XM_3_LAYER_M15_M5_M1"
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({ status: "COOLDOWN", mode: "XM_3_LAYER_M15_M5_M1" });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        mode: "XM_3_LAYER_M15_M5_M1"
      });
    }

    // MUM VERİ ÇEKMEDEN & AÇILIŞ GAP BOŞLUĞU DOLMADAN GÜNE BAŞLAMAMA KORUMASI
    const currentCandle = candles[candles.length - 1];
    const windowSpanMs = currentCandle.time - candles[candles.length - 21].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({ status: "MARKET_OPEN_WARMUP", mode: "XM_3_LAYER_M15_M5_M1" });
    }

    const closedM1 = candles.slice(0, candles.length - 1);
    const m5Bars = aggregateClosedTFBars(closedM1, 5);
    const m15Bars = aggregateClosedTFBars(closedM1, 15);

    if (closedM1.length < 100 || m5Bars.length < 60 || m15Bars.length < 30) {
      return res.status(200).json({
        status: "INSUFFICIENT_MTF_BARS",
        m1: closedM1.length,
        m5: m5Bars.length,
        m15: m15Bars.length,
        mode: "XM_3_LAYER_M15_M5_M1"
      });
    }

    // --- KATMAN 1: M15 PUSULA (TREND + M15 RSI DÖNÜŞ ONAYLI LİKİDİTE SÜPÜRMESİ) ---
    const L15 = m15Bars.length - 1;
    const c15Arr = m15Bars.map(b => b.close);
    const e20_15 = calculateEMAArray(c15Arr, 20);
    const e50_15 = calculateEMAArray(c15Arr, 50);
    const r14_15 = calculateRSIArray(c15Arr, 14);

    const m15Cur = m15Bars[L15];
    const prev8_15 = m15Bars.slice(L15 - 8, L15);
    const ll15_8 = Math.min(...prev8_15.map(b => b.low));
    const hh15_8 = Math.max(...prev8_15.map(b => b.high));
    const minR15_3 = Math.min(...r14_15.slice(L15 - 2, L15 + 1));
    const maxR15_3 = Math.max(...r14_15.slice(L15 - 2, L15 + 1));

    const m15TrL = (m15Cur.close > e50_15[L15]) && (e20_15[L15] > e50_15[L15]);
    const m15TrS = (m15Cur.close < e50_15[L15]) && (e20_15[L15] < e50_15[L15]);
    const m15SwL = ((m15Cur.low <= ll15_8) && (m15Cur.close > ll15_8)) || (minR15_3 <= M15_RSI_LOW && r14_15[L15] > r14_15[L15 - 1]);
    const m15SwS = ((m15Cur.high >= hh15_8) && (m15Cur.close < hh15_8)) || (maxR15_3 >= M15_RSI_HIGH && r14_15[L15] < r14_15[L15 - 1]);

    const m15AllowL = m15TrL || m15SwL;
    const m15AllowS = m15TrS || m15SwS;

    // --- KATMAN 2: M5 KURULUM BÖLGESİ (KURULUM A: DÖNÜŞ + KURULUM B: PULLBACK) ---
    const L5 = m5Bars.length - 1;
    const m5Cur = m5Bars[L5];
    const c5Arr = m5Bars.map(b => b.close);
    const e20_5 = calculateEMAArray(c5Arr, 20);
    const e50_5 = calculateEMAArray(c5Arr, 50);
    const r14_5 = calculateRSIArray(c5Arr, 14);
    const atr5Arr = calculateATRArray(m5Bars, 14);
    const adx5Arr = calculateADXArray(m5Bars, 14);

    const m5AtrNow = atr5Arr[L5];
    const m5AdxNow = adx5Arr[L5];
    const m5AtrOk = m5AtrNow >= MIN_M5_ATR;

    // SL Sonrası M5 EMA 20 Yön Kilidi
    let buyDirLockedBySl = false;
    let sellDirLockedBySl = false;

    if (closedSorted.length > 0 && closedSorted[0].status === 'SL_HIT') {
      const lastSl = closedSorted[0];
      const slClosedAt = Number(lastSl.closedAt || 0);
      if (lastSl.direction === 'BUY') {
        let resetAbove = false;
        for (let i = 0; i <= L5; i++) {
          if ((m5Bars[i].time + 300000) > slClosedAt && m5Bars[i].close > e20_5[i]) {
            resetAbove = true;
            break;
          }
        }
        if (!resetAbove) buyDirLockedBySl = true;
      } else if (lastSl.direction === 'SELL') {
        let resetBelow = false;
        for (let i = 0; i <= L5; i++) {
          if ((m5Bars[i].time + 300000) > slClosedAt && m5Bars[i].close < e20_5[i]) {
            resetBelow = true;
            break;
          }
        }
        if (!resetBelow) sellDirLockedBySl = true;
      }
    }

    // Kurulum A: M5 12-Bar İkili Dip/Tepe + RSI Uyumsuzluğu + EMA 20 Kırılımı
    const leg1Bars5 = m5Bars.slice(L5 - 11, L5 - 2);
    const leg1Rsi5 = r14_5.slice(L5 - 11, L5 - 2);
    const leg1L = Math.min(...leg1Bars5.map(b => b.low));
    const leg1RL = Math.min(...leg1Rsi5);
    const leg1H = Math.max(...leg1Bars5.map(b => b.high));
    const leg1RH = Math.max(...leg1Rsi5);

    const recBars5 = m5Bars.slice(L5 - 2, L5 + 1);
    const recRsi5 = r14_5.slice(L5 - 2, L5 + 1);
    const recL = Math.min(...recBars5.map(b => b.low));
    const recRL = Math.min(...recRsi5);
    const recH = Math.max(...recBars5.map(b => b.high));
    const recRH = Math.max(...recRsi5);

    const setAL = (leg1RL <= 38.0) && (recL <= leg1L + 2.0) && (recL >= leg1L - 1.5) && (recRL >= leg1RL + 2.0) && (m5Cur.close > e20_5[L5]) && (m5Cur.close > m5Cur.open) && (r14_5[L5] >= 45.0) && (r14_5[L5] <= 68.0);
    const setAS = (leg1RH >= 62.0) && (recH >= leg1H - 2.0) && (recH <= leg1H + 1.5) && (recRH <= leg1RH - 2.0) && (m5Cur.close < e20_5[L5]) && (m5Cur.close < m5Cur.open) && (r14_5[L5] <= 55.0) && (r14_5[L5] >= 32.0);

    // Kurulum B: Aktif M5 Trendinde EMA 20 - EMA 50 Arası Pullback
    const setBL = (e20_5[L5] > e50_5[L5]) && (m5AdxNow >= 20.0) && (m5Cur.low <= e20_5[L5] + 0.30 * m5AtrNow) && (m5Cur.close >= e50_5[L5]) && (r14_5[L5] >= 44.0) && (r14_5[L5] <= 60.0);
    const setBS = (e20_5[L5] < e50_5[L5]) && (m5AdxNow >= 20.0) && (m5Cur.high >= e20_5[L5] - 0.30 * m5AtrNow) && (m5Cur.close <= e50_5[L5]) && (r14_5[L5] <= 56.0) && (r14_5[L5] >= 40.0);

    const m5SetupL = setAL || setBL;
    const m5SetupS = setAS || setBS;

    // --- KATMAN 3: M1 SNIPER TETİK ---
    const L1 = closedM1.length - 1;
    const c1 = closedM1[L1];
    const c1Arr = closedM1.map(b => b.close);
    const e9_1 = calculateEMAArray(c1Arr, 9);
    const e20_1 = calculateEMAArray(c1Arr, 20);
    const r14_1 = calculateRSIArray(c1Arr, 14);

    const prev5_1 = closedM1.slice(L1 - M1_BREAK_LEN, L1);
    const hh1_5 = Math.max(...prev5_1.map(b => b.high));
    const ll1_5 = Math.min(...prev5_1.map(b => b.low));
    const body1 = Math.abs(c1.close - c1.open);

    const m1TrigL = (c1.close > hh1_5) && (c1.close > c1.open) && (body1 >= M1_MIN_BODY) && (c1.close > e9_1[L1]) && (c1.close > e20_1[L1]) && (r14_1[L1] <= M1_MAX_RSI_LONG);
    const m1TrigS = (c1.close < ll1_5) && (c1.close < c1.open) && (body1 >= M1_MIN_BODY) && (c1.close < e9_1[L1]) && (c1.close < e20_1[L1]) && (r14_1[L1] >= M1_MIN_RSI_SHORT);

    const isNewM5Window = m5Cur.time > lastScannedM5Ts;
    const goLong = isNewM5Window && m5AtrOk && !buyDirLockedBySl && m15AllowL && m5SetupL && m1TrigL;
    const goShort = !goLong && isNewM5Window && m5AtrOk && !sellDirLockedBySl && m15AllowS && m5SetupS && m1TrigS;

    if (!goLong && !goShort) {
      return res.status(200).json({
        status: "SCANNING_3_LAYER_M1",
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        lotSize: LOT_SIZE,
        m15AllowL,
        m15AllowS,
        m15Rsi: parseFloat(r14_15[L15].toFixed(1)),
        m15Ema50: parseFloat(e50_15[L15].toFixed(2)),
        m5Atr: parseFloat(m5AtrNow.toFixed(2)),
        m5Ema20: parseFloat(e20_5[L5].toFixed(2)),
        m5Rsi: parseFloat(r14_5[L5].toFixed(1)),
        m1Rsi: parseFloat(r14_1[L1].toFixed(1)),
        buyDirLockedBySl,
        sellDirLockedBySl,
        mode: "XM_3_LAYER_M15_M5_M1"
      });
    }

    // M5 penceresini kilitle ki aynı M5 bloğunda mükerrer işlem açmasın
    await fetch(`${FIREBASE_BASE_URL}/last_scanned_m5_bar_ts.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(m5Cur.time)
    });

    // =========================================================================
    // MODÜL 3: SİNYALİ KAYDET, TELEGRAM'A AT VE DOĞRUDAN VPS'E DÖNDÜR
    // =========================================================================
    const isBuy = goLong;
    const isRev = isBuy ? setAL : setAS;
    const entry = isBuy ? goldData.ask : goldData.bid;
    const dynSlDist = parseFloat(Math.min(MAX_SL_DOLLAR, Math.max(MIN_SL_DOLLAR, ATR_MULT_SL * m5AtrNow)).toFixed(2));

    const setupType = isRev
      ? (isBuy ? "M5_DONUS_LONG" : "M5_DONUS_SHORT")
      : (isBuy ? "M5_PULLBACK_LONG" : "M5_PULLBACK_SHORT");

    const newSignal = {
      id: `gold_${Date.now()}`,
      symbol: MT5_SYMBOL,
      source: goldData.source,
      engineModule: isRev ? "3LAYER_M5_REV" : "3LAYER_M5_PULLBACK",
      setupType,
      direction: isBuy ? "BUY" : "SELL",
      lotSize: LOT_SIZE,
      entry: parseFloat(entry.toFixed(2)),
      tpDist: TP_DOLLAR,
      slDist: dynSlDist,
      tp: parseFloat((isBuy ? entry + TP_DOLLAR : entry - TP_DOLLAR).toFixed(2)),
      sl: parseFloat((isBuy ? entry - dynSlDist : entry + dynSlDist).toFixed(2)),
      stepLocks: STEP_LOCKS,
      trailStart: TRAIL_START,
      trailGap: TRAIL_GAP,
      maxHoldMinutes: MAX_HOLD_MINUTES,
      m5Atr: parseFloat(m5AtrNow.toFixed(2)),
      m5Ema20: parseFloat(e20_5[L5].toFixed(2)),
      m15Ema50: parseFloat(e50_15[L15].toFixed(2)),
      brakeEma: parseFloat(e20_1[L1].toFixed(2)),
      rsiM15: parseFloat(r14_15[L15].toFixed(1)),
      rsiM5: parseFloat(r14_5[L5].toFixed(1)),
      rsiM1: parseFloat(r14_1[L1].toFixed(1)),
      closedM5Time: m5Cur.time,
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

    const titleTag = isRev
      ? "3-KATMAN M5 DÖNÜŞ + M1 SNIPER"
      : "3-KATMAN M5 PULLBACK + M1 SNIPER";

    const dirLabel = isRev
      ? (isBuy ? '🟢 M5 DÖNÜŞ LONG (BUY)' : '🔴 M5 DÖNÜŞ SHORT (SELL)')
      : (isBuy ? '🟢 M5 PULLBACK LONG (BUY)' : '🔴 M5 PULLBACK SHORT (SELL)');

    const expectedSlUsd = (dynSlDist * LOT_SIZE * 100).toFixed(0);

    const entryMsg =
      `🏆 <b>XAUUSD (GOLD) | ${titleTag}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${dirLabel}\n` +
      `🧭 <b>Katman 1 (M15 Pusula):</b> EMA50 <code>$${newSignal.m15Ema50.toFixed(2)}</code> | RSI15: <code>${newSignal.rsiM15}</code> ✓\n` +
      `📐 <b>Katman 2 (M5 Kurulum):</b> EMA20 <code>$${newSignal.m5Ema20.toFixed(2)}</code> | ATR5: <code>$${newSignal.m5Atr.toFixed(2)}</code> ✓\n` +
      `⚡ <b>Katman 3 (M1 Tetik):</b> RSI1: <code>${newSignal.rsiM1}</code> | 5m Kutu Kırılımı ✓\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code>\n` +
      `🛑 <b>Dinamik M5-ATR SL (-$${dynSlDist.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code> (-$${expectedSlUsd})\n` +
      `🔒 <b>Kademeli Kilit:</b> <code>+$12➔+$4 | +$20➔+$13</code>\n` +
      `🚀 <b>İz Süren Stop:</b> <code>+$28 sonrası $11 geriden takip (Max TP +$65)</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot işledi; 0.5 sn iz süren kâr kilidi devrede!</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "XM_3_LAYER_M15_M5_M1",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
