export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 (5-MOTOR + SABİT $6 TP + 1SL 10M/10BAR)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";
    const LOT_SIZE = 0.50;                        // CANLI BAZ LOT: 0.50 LOT SABİT
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. CANLI XM SPREAD ($0.80)
    const MAX_CONCURRENT_BASE = 2;                // İLK DALGA KİLİTLENİNCE EN FAZLA 2 EŞZAMANLI ANA DALGA

    // M1 SNIPER TETİK & ULTRA KORUMA EŞİKLERİ
    const M1_BREAK_LEN = 5;                       // M1 KISA KUTU KIRILIM PENCERESİ (5 MUM)
    const M1_MIN_BODY = 0.45;                     // M1 TETİK MUMU MİN. DOLU GÖVDE ($0.45)
    const M1_MAX_CLIMAX_BODY = 4.50;              // FİLTRE 2: TÜKENİŞ MUMU SINIRI (M1 GÖVDE <= $4.50)
    const M1_SUBWAVE_MIN_BODY = 0.60;             // MOTOR E (M1 ARA DALGA) MİN. GÖVDE ($0.60)
    const M1_MAX_RSI_LONG = 70.0;                 // M1 LONG MAKS. RSI(14) SINIRI
    const M1_MIN_RSI_SHORT = 30.0;                // M1 SHORT MİN. RSI(14) SINIRI

    const MIN_M5_ATR = 2.00;                      // M5 VOLATİLİTE KORUMASI (ATR >= $2.00)
    const MAX_EMA20_DIST_ATR = 2.20;              // FİLTRE 1: M5 EMA20 AŞIRI UZAMA SINIRI (<= 2.2 * ATR5)
    const MIN_M15_TREND_ADX = 18.0;               // FİLTRE 3: TREND MOTORLARINDA (B,C,E) M15 ADX >= 18
    const M15_RSI_LOW = 35.0;                     // M15 DİP LİKİDİTE SÜPÜRME RSI EŞİĞİ
    const M15_RSI_HIGH = 65.0;                    // M15 TEPE LİKİDİTE SÜPÜRME RSI EŞİĞİ

    // SABİT $6.00 TP, DİNAMİK STOP (DOKUNULMADI) & PİRAMİT İPTAL
    const TP_DOLLAR = 6.00;                       // SABİT TEK TP HEDEFİ (+$6.00 ONS = +$300 @ 0.50L)
    const ATR_MULT_SL = 2.20;                     // DİNAMİK M5-ATR STOP ÇARPANI
    const MIN_SL_DOLLAR = 8.00;                   // MİNİMUM ANA STOP-LOSS (-$8.00 ONS)
    const MAX_SL_DOLLAR = 10.00;                  // MAKSİMUM ANA STOP-LOSS (-$10.00 ONS)
    const STEP_LOCKS = [];                        // SABİT $6 TP MODUNDA ÖN-KİLİT KAPALI (SL MANTIĞI SABİT)
    const PYRAMID_LEVELS = [];                    // PİRAMİT İPTAL EDİLDİ
    const TRAIL_START = 999999.0;                 // SABİT $6 TP MODUNDA İZ SÜREN KAPALI
    const TRAIL_GAP = 10.00;
    const TIGHT_TRAIL_START = 999999.0;
    const TIGHT_TRAIL_GAP = 6.00;
    const MAX_HOLD_MINUTES = 9999;

    // SEANS KALKANI & SOĞUMA / SİGORTA PENCERELERİ (TSİ / UTC+3)
    const DAILY_CLOSE_LOCK_START = 0.00;          // GECE 00:00 (TR) YENİ GİRİŞ KİLİDİ (SWAP & ROLLOVER ÖNÜ)
    const DAILY_CLOSE_LOCK_END = 2.00;            // GECE 02:00 (TR) YENİ GÜN AÇILIŞ SAATİ
    const TRAP_WINDOWS_TR = [
      [7.75, 14.00, "07:45-14:00 (Avrupa/Londra Açılış Önü & Öğle Testeresi Kalkanı)"],
      [17.75, 22.00, "17:45-22:00 (Londra Kapanış Önü & Sığ Seans Kalkanı)"]
    ];

    const SIGNAL_COOLDOWN_MS = 8 * 60 * 1000;          // NORMAL SİNYALLER ARASI 8 DK SOĞUMA
    const SINGLE_SL_COOLDOWN_MS = 10 * 60 * 1000;      // 1 ANA STOP SONRASI ZORUNLU 10 DK BEKLEME
    const SINGLE_SL_MIN_BARS = 10;                     // 1 ANA STOP SONRASI ZORUNLU 10 KAPALI M1 MUMU BEKLEME
    const POST_BIG_WIN_THRESHOLD_OZ = 18.0;            // BÜYÜK DALGA HASADI EŞİĞİ (+$18+ ONS)
    const POST_BIG_WIN_COOLDOWN_MS = 35 * 60 * 1000;   // +$18+ HASAT SONRASI 35 DK YORGUN PİYASA MOLASI
    const DOUBLE_SL_COOLDOWN_MS = 30 * 60 * 1000;      // ÜST ÜSTE 2 ANA SL SONRASI 30 DK MOLA
    const TRIPLE_SL_SAME_DAY_COOLDOWN_MS = 180 * 60 * 1000; // AYNI GÜN ÜST ÜSTE 3 ANA SL SONRASI 3 SAAT SEANS SİGORTASI
    const MAX_WINDOW_GAP_MS = 35 * 60 * 1000;          // AÇILIŞ GAP MUMU KORUMASI (20 TAZE MUM)
    const MAX_FEED_STALE_MS = 35 * 1000;               // XM VERİSİ 35 SN'DEN ESKİYSE BEKLE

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

    function aggregateClosedTFBars(closedM1Bars, tfMinutes, currentOpenM1Time) {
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
      const cutoffTime = currentOpenM1Time || (closedM1Bars[closedM1Bars.length - 1].time + 60000);
      return sorted.filter(bar => (bar.time + tfMs) <= cutoffTime);
    }

    function getTurkeyDateObj(ts = Date.now()) {
      return new Date(ts + 3 * 3600 * 1000);
    }

    function getTradingSessionDateKey(ts = Date.now()) {
      const shifted = new Date(ts + 3 * 3600 * 1000 - 2 * 3600 * 1000);
      const y = shifted.getUTCFullYear();
      const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
      const d = String(shifted.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }

    const nowUtc3 = getTurkeyDateObj();
    const dayOfWeek = nowUtc3.getUTCDay();
    const hourUtc3 = nowUtc3.getUTCHours();
    const minUtc3 = nowUtc3.getUTCMinutes();
    const hourDec = hourUtc3 + minUtc3 / 60;
    const isWeekendClosed = (dayOfWeek === 0) || (dayOfWeek === 6);

    // =========================================================================
    // 1. CANLI XM GLOBAL MT5 MUM VE SİNYAL DURUMU OKUMA
    // =========================================================================
    const [feedRes, gsRes, lsRes, lcRes] = await Promise.all([
      fetch(`${FIREBASE_BASE_URL}/mt5_live_feed.json`),
      fetch(`${FIREBASE_BASE_URL}/gold_signals.json`),
      fetch(`${FIREBASE_BASE_URL}/last_gold_signal_ts.json`),
      fetch(`${FIREBASE_BASE_URL}/last_signal_candle_ts.json`)
    ]);

    const feed = await feedRes.json();
    const goldSignals = (await gsRes.json()) || {};
    const lastSignalTimestamp = Number(await lsRes.json()) || 0;
    const lastSignalCandleTs = Number(await lcRes.json()) || 0;

    const hasValidFeed = feed && Array.isArray(feed.candles) && feed.candles.length >= 450;
    const candles = hasValidFeed
      ? feed.candles.map(c => ({
          time: Number(c.time),
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close)
        })).sort((a, b) => a.time - b.time)
      : [];

    const currentCandle = candles.length > 0 ? candles[candles.length - 1] : { time: Date.now(), close: 0 };
    const bid = Number(feed?.bid) || currentCandle.close;
    const ask = Number(feed?.ask) || currentCandle.close;
    const spread = parseFloat((ask - bid).toFixed(2));
    const goldData = {
      bid,
      ask,
      spread,
      candles,
      source: `XM_MT5:${feed?.server || "XMGlobal"}`
    };

    // =========================================================================
    // MODÜL 1: AÇIK POZİSYON KAPANMA KONTROLÜ (CUMA 00:30 DAHİL HER AN AKTİF!)
    // =========================================================================
    const activeBaseSignals = [];

    for (const [sigKey, sig] of Object.entries(goldSignals)) {
      if (!sig || sig.status !== 'OPEN') continue;

      if (sig.vpsExecuted === true && sig.mt5Status && sig.mt5Status !== 'EXECUTED') {
        sig.status = 'SKIPPED_BY_BRIDGE';
        await patchFirebaseSignal(sigKey, { status: 'SKIPPED_BY_BRIDGE', closedAt: Date.now(), closedCandleTime: currentCandle.time });
        continue;
      }

      if (sig.vpsExecuted === false && sig.createdAt && (Date.now() - sig.createdAt) > 90000) {
        sig.status = 'SKIPPED_BY_BRIDGE';
        await patchFirebaseSignal(sigKey, { status: 'SKIPPED_BY_BRIDGE', closedAt: Date.now(), closedCandleTime: currentCandle.time });
        continue;
      }

      const isBuy = sig.direction === 'BUY';
      const isPyr = sig.isPyramid === true;
      const isExecutedOnMt5 = (sig.vpsExecuted === true && sig.mt5Status === 'EXECUTED');
      const entryRef = Number(sig.mt5EntryPrice || sig.entry);
      const closeCheckPrice = isBuy ? goldData.bid : goldData.ask;
      const diffDollar = isBuy ? (closeCheckPrice - entryRef) : (entryRef - closeCheckPrice);

      const activeSlPrice = Number(sig.mt5SlPrice || sig.sl);
      const targetTp = Number(sig.tpDist || Math.abs(sig.tp - sig.entry));
      const isClosedOnMt5 = sig.mt5Closed === true;

      if (isExecutedOnMt5 && !isClosedOnMt5) {
        if (!isPyr) {
          activeBaseSignals.push({ sigKey, sig, slLockedInProfit: false });
        }
        continue;
      }

      const realizedMove = isClosedOnMt5 && sig.mt5RealizedDollar !== undefined
        ? Number(sig.mt5RealizedDollar)
        : diffDollar;
      const finalExitPrice = isClosedOnMt5 && sig.mt5ClosePrice
        ? Number(sig.mt5ClosePrice)
        : closeCheckPrice;

      const fallbackTpHit = !isExecutedOnMt5 && hasValidFeed && (diffDollar >= targetTp);
      const fallbackSlHit = !isExecutedOnMt5 && hasValidFeed && (isBuy ? goldData.bid <= activeSlPrice : goldData.ask >= activeSlPrice);

      // KÂRLI / SABİT TP KAPANIŞI
      if ((isClosedOnMt5 && realizedMove >= -0.05) || (fallbackTpHit && realizedMove >= 0) || (fallbackSlHit && realizedMove >= 0)) {
        const closedAtNow = Date.now();
        const cleanRealized = parseFloat(realizedMove.toFixed(2));
        const usedLot = sig.lotSize || LOT_SIZE;
        const rawUsd = sig.mt5ProfitUsd !== undefined
          ? Number(sig.mt5ProfitUsd)
          : (cleanRealized * usedLot * 100);

        const pyrBadge = isPyr ? ` [PİRAMİT +${sig.pyramidStage || 1}]` : "";
        let tpLabel = `SABİT TP (+$${targetTp.toFixed(0)}) GELDİ${pyrBadge} 🎯`;
        if (sig.mt5CloseReason === 'FRIDAY_0030_CLOSE') {
          tpLabel = `CUMA 00:30 HAFTA SONU KÂR KAPANIŞI${pyrBadge} 🎯`;
        }

        const tpMsg =
          `🎯 <b>XAUUSD (GOLD) | ${tpLabel}</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || '5_MOTOR_M1'})\n` +
          `💵 <b>XM Giriş:</b> <code>$${entryRef.toFixed(2)}</code> | <b>Çıkış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
          `💰 <b>Sonuç:</b> <b>+${cleanRealized.toFixed(2)}$ Ons</b> (${usedLot.toFixed(2)} Lot: <b>+$${rawUsd.toFixed(2)}</b>)`;

        await sendTelegramAlert(tpMsg);
        await patchFirebaseSignal(sigKey, {
          status: 'TP_HIT',
          exitPrice: finalExitPrice,
          closedAt: closedAtNow,
          closedCandleTime: currentCandle.time,
          realizedDollar: cleanRealized,
          realizedUsd: parseFloat(rawUsd.toFixed(2))
        });
        sig.status = 'TP_HIT';
        sig.closedAt = closedAtNow;
        sig.closedCandleTime = currentCandle.time;
        sig.realizedDollar = cleanRealized;
        sig.realizedUsd = parseFloat(rawUsd.toFixed(2));
        continue;
      }

      // STOP-LOSS KAPANIŞI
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
          : "ANA DALGA DİNAMİK STOP KAPANIŞI";

        const slMsg =
          `🛑 <b>XAUUSD (GOLD) | ${slTitle}</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🧭 <b>İşlem:</b> ${isBuy ? '🟢 LONG' : '🔴 SHORT'} (${sig.setupType || '5_MOTOR_M1'})\n` +
          `💵 <b>XM Giriş:</b> <code>$${entryRef.toFixed(2)}</code> | <b>Çıkış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
          `💸 <b>Sonuç:</b> <b>-$${Math.abs(cleanRealized).toFixed(2)} Ons</b> (${usedLot.toFixed(2)} Lot: <b>-$${Math.abs(rawUsd).toFixed(2)}</b>)`;

        await sendTelegramAlert(slMsg);
        await patchFirebaseSignal(sigKey, {
          status: finalStatus,
          exitPrice: finalExitPrice,
          closedAt: closedAtNow,
          closedCandleTime: currentCandle.time,
          realizedDollar: cleanRealized,
          realizedUsd: parseFloat(rawUsd.toFixed(2))
        });
        sig.status = finalStatus;
        sig.closedAt = closedAtNow;
        sig.closedCandleTime = currentCandle.time;
        sig.realizedDollar = cleanRealized;
        sig.realizedUsd = parseFloat(rawUsd.toFixed(2));
        continue;
      }

      if (!isPyr) {
        activeBaseSignals.push({ sigKey, sig, slLockedInProfit: false });
      }
    }

    // =========================================================================
    // SEANS SONU (00:31 - 00:40 TR) GÜNLÜK ÖZET RAPORU
    // =========================================================================
    if (hourUtc3 === 0 && minUtc3 >= 31 && minUtc3 <= 40 && dayOfWeek >= 2 && dayOfWeek <= 6) {
      const reportDateKey = getTradingSessionDateKey(Date.now() - 3 * 3600 * 1000);
      const lastReportRes = await fetch(`${FIREBASE_BASE_URL}/last_daily_summary_date.json`);
      const lastSentDate = await lastReportRes.json();

      if (lastSentDate !== reportDateKey) {
        await fetch(`${FIREBASE_BASE_URL}/last_daily_summary_date.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reportDateKey)
        });

        const daySignals = Object.values(goldSignals).filter(s => {
          if (!s || !s.createdAt || s.status === 'SKIPPED_BY_BRIDGE') return false;
          return getTradingSessionDateKey(s.createdAt) === reportDateKey;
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
            if (move >= -0.05) tpCount++;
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
          `📌 <b>Toplam İşlenen Emir:</b> ${daySignals.length} Adet\n` +
          `🎯 <b>Kârlı / Sabit TP Kapanış:</b> ${tpCount} Adet\n` +
          `🛑 <b>Stop-Loss (SL):</b> ${slCount} Adet\n` +
          `⏳ <b>Açık Kalan:</b> ${openCount} Adet\n` +
          `📈 <b>İsabet Oranı:</b> %${winRate}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 <b>Toplam Ons Kazanımı:</b> <b>${signPrefix}$${totalDollarMove.toFixed(2)}</b>\n` +
          `💵 <b>Net Kasa Karşılığı:</b> <b>${totalNetUsd >= 0 ? '+' : ''}$${totalNetUsd.toFixed(2)}</b>`;

        await sendTelegramAlert(summaryMsg);
      }
    }

    if (isWeekendClosed) {
      return res.status(200).json({ status: "WEEKEND_CLOSED", message: "Hafta sonu altın piyasası beklemede." });
    }

    if (!hasValidFeed) {
      return res.status(200).json({ status: "WAITING_XM_MT5_FEED", count: feed?.candles?.length || 0 });
    }

    const ageMs = Date.now() - (feed.updatedAt || 0);
    if (ageMs > MAX_FEED_STALE_MS) {
      return res.status(200).json({ status: "STALE_XM_MT5_FEED", ageSec: Math.round(ageMs / 1000) });
    }

    const canScanNewWave = (activeBaseSignals.length === 0) ||
      (activeBaseSignals.length < MAX_CONCURRENT_BASE && activeBaseSignals.every(item => item.slLockedInProfit));

    if (!canScanNewWave) {
      return res.status(200).json({
        status: "TRACKING_ACTIVE_WAVE",
        activeBaseCount: activeBaseSignals.length,
        bid: goldData.bid,
        ask: goldData.ask,
        lotSize: LOT_SIZE,
        tpDollar: TP_DOLLAR,
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    // =========================================================================
    // MODÜL 2: TUZAK SAAT KALKANI, SEANS SİGORTALARI VE 5-MOTOR TARAMASI
    // =========================================================================
    if (hourDec >= DAILY_CLOSE_LOCK_START && hourDec < DAILY_CLOSE_LOCK_END) {
      return res.status(200).json({
        status: "DAILY_CLOSE_ROLLOVER_LOCK",
        windowTr: "00:00-02:00",
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    for (const [wStart, wEnd, wLabel] of TRAP_WINDOWS_TR) {
      if (hourDec >= wStart && hourDec < wEnd) {
        return res.status(200).json({
          status: "TRAP_SESSION_SHIELD_ACTIVE",
          windowTr: wLabel,
          activeLockedWaves: activeBaseSignals.length,
          bid: goldData.bid,
          ask: goldData.ask,
          mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
        });
      }
    }

    const closedBaseSorted = Object.values(goldSignals)
      .filter(s => s && !s.isPyramid && (s.status === 'TP_HIT' || s.status === 'SL_HIT') && s.closedAt)
      .sort((a, b) => b.closedAt - a.closedAt);

    // KURAL 1: Aynı Seans Gününde Üst Üste 3 Ana Stop Sonrası 3 Saat (180 dk) Seans Sigortası
    const currentSessKey = getTradingSessionDateKey(Date.now());
    let sameDayConsecSl = 0;
    for (const s of closedBaseSorted) {
      if (getTradingSessionDateKey(s.createdAt || s.closedAt) !== currentSessKey) break;
      if (s.status === 'SL_HIT') sameDayConsecSl++;
      else break;
    }

    if (sameDayConsecSl >= 3 && (Date.now() - closedBaseSorted[0].closedAt) < TRIPLE_SL_SAME_DAY_COOLDOWN_MS) {
      const remainMin = Math.ceil((TRIPLE_SL_SAME_DAY_COOLDOWN_MS - (Date.now() - closedBaseSorted[0].closedAt)) / 60000);
      return res.status(200).json({
        status: "TRIPLE_SL_3H_SESSION_SHIELD",
        remainingMinutes: remainMin,
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    // Üst Üste 2 Ana Stop Sonrası 30 dk Soğuma
    if (
      closedBaseSorted.length >= 2 &&
      closedBaseSorted[0].status === 'SL_HIT' &&
      closedBaseSorted[1].status === 'SL_HIT' &&
      (Date.now() - closedBaseSorted[0].closedAt) < DOUBLE_SL_COOLDOWN_MS
    ) {
      const remainMin = Math.ceil((DOUBLE_SL_COOLDOWN_MS - (Date.now() - closedBaseSorted[0].closedAt)) / 60000);
      return res.status(200).json({
        status: "DOUBLE_SL_30M_COOLDOWN",
        remainingMinutes: remainMin,
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    // YENİ KURAL: Tek Ana Stop (1 SL) Sonrası Zorunlu 10 Dakika + 10 Kapalı M1 Mumu Bekleme
    const closedM1 = candles.slice(0, candles.length - 1);
    if (closedBaseSorted.length > 0 && closedBaseSorted[0].status === 'SL_HIT') {
      const lastSl = closedBaseSorted[0];
      const elapsedSinceSlMs = Date.now() - Number(lastSl.closedAt);
      const slCandleTs = Number(lastSl.closedCandleTime || 0);
      const barsAfterSl = slCandleTs > 0
        ? closedM1.filter(b => b.time > slCandleTs).length
        : Math.floor(elapsedSinceSlMs / 60000);

      if (elapsedSinceSlMs < SINGLE_SL_COOLDOWN_MS || barsAfterSl < SINGLE_SL_MIN_BARS) {
        const remainSec = Math.max(0, Math.ceil((SINGLE_SL_COOLDOWN_MS - elapsedSinceSlMs) / 1000));
        const remainBars = Math.max(0, SINGLE_SL_MIN_BARS - barsAfterSl);
        return res.status(200).json({
          status: "SINGLE_SL_10M_10BAR_COOLDOWN",
          remainingSeconds: remainSec,
          remainingBars: remainBars,
          lockedDirection: lastSl.direction,
          mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
        });
      }
    }

    // KURAL 2: Büyük Dalga Hasadı (+$18+ Ons) Sonrası 35 dk Yorgun Piyasa Dinlenmesi
    const lastBigBaseWin = closedBaseSorted.find(s => Number(s.realizedDollar || 0) >= POST_BIG_WIN_THRESHOLD_OZ);
    if (lastBigBaseWin && (Date.now() - lastBigBaseWin.closedAt) < POST_BIG_WIN_COOLDOWN_MS) {
      const remainMin = Math.ceil((POST_BIG_WIN_COOLDOWN_MS - (Date.now() - lastBigBaseWin.closedAt)) / 60000);
      return res.status(200).json({
        status: "POST_BIG_WAVE_35M_COOLDOWN",
        remainingMinutes: remainMin,
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({ status: "COOLDOWN_8M", mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR" });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    const windowSpanMs = currentCandle.time - candles[candles.length - 21].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({ status: "MARKET_OPEN_WARMUP", mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR" });
    }

    const m5Bars = aggregateClosedTFBars(closedM1, 5, currentCandle.time);
    const m15Bars = aggregateClosedTFBars(closedM1, 15, currentCandle.time);

    if (closedM1.length < 120 || m5Bars.length < 60 || m15Bars.length < 30) {
      return res.status(200).json({
        status: "INSUFFICIENT_MTF_BARS",
        m1: closedM1.length,
        m5: m5Bars.length,
        m15: m15Bars.length,
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    const L1 = closedM1.length - 1;
    const c1 = closedM1[L1];
    if (c1.time <= lastSignalCandleTs) {
      return res.status(200).json({ status: "CANDLE_ALREADY_SIGNALED", mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR" });
    }

    // --- KATMAN 1: M15 PUSULA, M15 ADX & MOTOR D ---
    const L15 = m15Bars.length - 1;
    const m15Cur = m15Bars[L15];
    const c15Arr = m15Bars.map(b => b.close);
    const e20_15 = calculateEMAArray(c15Arr, 20);
    const e50_15 = calculateEMAArray(c15Arr, 50);
    const r14_15 = calculateRSIArray(c15Arr, 14);
    const adx15Arr = calculateADXArray(m15Bars, 14);
    const m15AdxNow = adx15Arr[L15];
    const m15TrendAdxOk = m15AdxNow >= MIN_M15_TREND_ADX;

    const prev8_15 = m15Bars.slice(L15 - 8, L15);
    const ll15_8 = Math.min(...prev8_15.map(b => b.low));
    const hh15_8 = Math.max(...prev8_15.map(b => b.high));
    const minR15_3 = Math.min(...r14_15.slice(L15 - 2, L15 + 1));
    const maxR15_3 = Math.max(...r14_15.slice(L15 - 2, L15 + 1));

    const m15TrL = (m15Cur.close > e50_15[L15]) && (e20_15[L15] > e50_15[L15]);
    const m15TrS = (m15Cur.close < e50_15[L15]) && (e20_15[L15] < e50_15[L15]);
    const m15StrongL = (m15Cur.close > e20_15[L15]) && (e20_15[L15] > e50_15[L15]);
    const m15StrongS = (m15Cur.close < e20_15[L15]) && (e20_15[L15] < e50_15[L15]);
    const m15SwL = ((m15Cur.low <= ll15_8) && (m15Cur.close > ll15_8)) || (minR15_3 <= M15_RSI_LOW && r14_15[L15] > r14_15[L15 - 1]);
    const m15SwS = ((m15Cur.high >= hh15_8) && (m15Cur.close < hh15_8)) || (maxR15_3 >= M15_RSI_HIGH && r14_15[L15] < r14_15[L15 - 1]);

    const m15AllowL = m15TrL || m15SwL;
    const m15AllowS = m15TrS || m15SwS;

    // --- KATMAN 2: M5 KURULUMLARI (MOTOR A, B, C) ---
    const L5 = m5Bars.length - 1;
    const m5Cur = m5Bars[L5];
    const c5Arr = m5Bars.map(b => b.close);
    const e9_5 = calculateEMAArray(c5Arr, 9);
    const e20_5 = calculateEMAArray(c5Arr, 20);
    const e50_5 = calculateEMAArray(c5Arr, 50);
    const r14_5 = calculateRSIArray(c5Arr, 14);
    const atr5Arr = calculateATRArray(m5Bars, 14);
    const adx5Arr = calculateADXArray(m5Bars, 14);

    const m5AtrNow = atr5Arr[L5];
    const m5AdxNow = adx5Arr[L5];
    const m5AtrOk = m5AtrNow >= MIN_M5_ATR;

    // STOP SONRASI YÖN KİLİDİ (10 MUM BEKLEME DOLDUKTAN SONRA KAPANAN M5 MUMU EMA20'Yİ GEÇENE KADAR KİLİTLİ KALIR)
    let buyDirLockedBySl = false;
    let sellDirLockedBySl = false;

    if (closedBaseSorted.length > 0 && closedBaseSorted[0].status === 'SL_HIT') {
      const lastSl = closedBaseSorted[0];
      const slCandleTs = Number(lastSl.closedCandleTime || 0);
      const minResetAfterTs = slCandleTs > 0
        ? (slCandleTs + SINGLE_SL_MIN_BARS * 60000)
        : (Number(lastSl.closedAt) + SINGLE_SL_COOLDOWN_MS);

      if (lastSl.direction === 'BUY') {
        let resetAbove = false;
        for (let i = 0; i <= L5; i++) {
          if ((m5Bars[i].time + 300000) > minResetAfterTs && m5Bars[i].close > e20_5[i]) {
            resetAbove = true;
            break;
          }
        }
        if (!resetAbove) buyDirLockedBySl = true;
      } else if (lastSl.direction === 'SELL') {
        let resetBelow = false;
        for (let i = 0; i <= L5; i++) {
          if ((m5Bars[i].time + 300000) > minResetAfterTs && m5Bars[i].close < e20_5[i]) {
            resetBelow = true;
            break;
          }
        }
        if (!resetBelow) sellDirLockedBySl = true;
      }
    }

    // MOTOR A: M5 12-Bar İkili Dip/Tepe + RSI Uyumsuzluğu + EMA 20 Kırılımı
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

    const setAL = m15AllowL && (leg1RL <= 38.0) && (recL <= leg1L + 2.0) && (recL >= leg1L - 1.5) && (recRL >= leg1RL + 2.0) && (m5Cur.close > e20_5[L5]) && (m5Cur.close > m5Cur.open) && (r14_5[L5] >= 45.0) && (r14_5[L5] <= 68.0);
    const setAS = m15AllowS && (leg1RH >= 62.0) && (recH >= leg1H - 2.0) && (recH <= leg1H + 1.5) && (recRH <= leg1RH - 2.0) && (m5Cur.close < e20_5[L5]) && (m5Cur.close < m5Cur.open) && (r14_5[L5] <= 55.0) && (r14_5[L5] >= 32.0);

    // MOTOR B: Aktif M5 Trendinde EMA 20 Pullback (M15 ADX >= 18 Filtreli)
    const setBL = m15AllowL && m15TrendAdxOk && (e20_5[L5] > e50_5[L5]) && (m5AdxNow >= 20.0) && (m5Cur.low <= e20_5[L5] + 0.30 * m5AtrNow) && (m5Cur.close > e20_5[L5]) && (r14_5[L5] >= 44.0) && (r14_5[L5] <= 60.0);
    const setBS = m15AllowS && m15TrendAdxOk && (e20_5[L5] < e50_5[L5]) && (m5AdxNow >= 20.0) && (m5Cur.high >= e20_5[L5] - 0.30 * m5AtrNow) && (m5Cur.close < e20_5[L5]) && (r14_5[L5] <= 56.0) && (r14_5[L5] >= 40.0);

    // MOTOR C: Güçlü Kopuş Trendinde M5 EMA 9 Hızlı Sörf (M15 ADX >= 18 & M5 ADX >= 28)
    const setCL = m15StrongL && m15TrendAdxOk && (e9_5[L5] > e20_5[L5]) && (e20_5[L5] > e50_5[L5]) && (m5AdxNow >= 28.0) && (m5Cur.low <= e9_5[L5] + 0.20 * m5AtrNow) && (m5Cur.close > e9_5[L5]) && (r14_5[L5] >= 52.0) && (r14_5[L5] <= 68.0);
    const setCS = m15StrongS && m15TrendAdxOk && (e9_5[L5] < e20_5[L5]) && (e20_5[L5] < e50_5[L5]) && (m5AdxNow >= 28.0) && (m5Cur.high >= e9_5[L5] - 0.20 * m5AtrNow) && (m5Cur.close < e9_5[L5]) && (r14_5[L5] <= 48.0) && (r14_5[L5] >= 32.0);

    // MOTOR D: M15 Ana W/M Dönüşü + RSI Uyumsuzluğu
    const leg1Bars15 = m15Bars.slice(L15 - 9, L15 - 1);
    const leg1Rsi15 = r14_15.slice(L15 - 9, L15 - 1);
    const m15Leg1L = Math.min(...leg1Bars15.map(b => b.low));
    const m15Leg1RL = Math.min(...leg1Rsi15);
    const m15Leg1H = Math.max(...leg1Bars15.map(b => b.high));
    const m15Leg1RH = Math.max(...leg1Rsi15);

    const recBars15 = m15Bars.slice(L15 - 1, L15 + 1);
    const recRsi15 = r14_15.slice(L15 - 1, L15 + 1);
    const m15RecL = Math.min(...recBars15.map(b => b.low));
    const m15RecRL = Math.min(...recRsi15);
    const m15RecH = Math.max(...recBars15.map(b => b.high));
    const m15RecRH = Math.max(...recRsi15);

    const setDL = (m15Leg1RL <= 36.0) && (m15RecL <= m15Leg1L + 3.0) && (m15RecL >= m15Leg1L - 2.0) && (m15RecRL >= m15Leg1RL + 2.5) && (m15Cur.close > m15Cur.open) && (m5Cur.close > e20_5[L5]);
    const setDS = (m15Leg1RH >= 64.0) && (m15RecH >= m15Leg1H - 3.0) && (m15RecH <= m15Leg1H + 2.0) && (m15RecRH <= m15Leg1RH - 2.5) && (m15Cur.close < m15Cur.open) && (m5Cur.close < e20_5[L5]);

    // --- KATMAN 3: M1 SNIPER TETİK, UZAMA/TÜKENİŞ KALKANI & MOTOR E ---
    const c1Arr = closedM1.map(b => b.close);
    const e9_1 = calculateEMAArray(c1Arr, 9);
    const e20_1 = calculateEMAArray(c1Arr, 20);
    const e50_1 = calculateEMAArray(c1Arr, 50);
    const r14_1 = calculateRSIArray(c1Arr, 14);

    const prev5_1 = closedM1.slice(L1 - M1_BREAK_LEN, L1);
    const hh1_5 = Math.max(...prev5_1.map(b => b.high));
    const ll1_5 = Math.min(...prev5_1.map(b => b.low));
    const body1 = Math.abs(c1.close - c1.open);

    const notClimaxCandle = body1 <= M1_MAX_CLIMAX_BODY;
    const notOverextendedL = (c1.close - e20_5[L5]) <= (MAX_EMA20_DIST_ATR * m5AtrNow);
    const notOverextendedS = (e20_5[L5] - c1.close) <= (MAX_EMA20_DIST_ATR * m5AtrNow);

    const m1TrigL = notClimaxCandle && notOverextendedL && (c1.close > hh1_5) && (c1.close > c1.open) && (body1 >= M1_MIN_BODY) && (c1.close > e9_1[L1]) && (c1.close > e20_1[L1]) && (r14_1[L1] <= M1_MAX_RSI_LONG);
    const m1TrigS = notClimaxCandle && notOverextendedS && (c1.close < ll1_5) && (c1.close < c1.open) && (body1 >= M1_MIN_BODY) && (c1.close < e9_1[L1]) && (c1.close < e20_1[L1]) && (r14_1[L1] >= M1_MIN_RSI_SHORT);

    let m1DipEma50L = false;
    let m1DipEma50S = false;
    for (let j = L1 - 4; j <= L1; j++) {
      if (closedM1[j].low <= e50_1[j] + 0.30) m1DipEma50L = true;
      if (closedM1[j].high >= e50_1[j] - 0.30) m1DipEma50S = true;
    }
    const setEL = m15StrongL && m15TrendAdxOk && (m5Cur.close > e20_5[L5]) && (e20_5[L5] > e50_5[L5]) && (m5AdxNow >= 25.0) && m1DipEma50L && (e20_1[L1] > e50_1[L1]) && (body1 >= M1_SUBWAVE_MIN_BODY);
    const setES = m15StrongS && m15TrendAdxOk && (m5Cur.close < e20_5[L5]) && (e20_5[L5] < e50_5[L5]) && (m5AdxNow >= 25.0) && m1DipEma50S && (e20_1[L1] < e50_1[L1]) && (body1 >= M1_SUBWAVE_MIN_BODY);

    const anySetupL = setAL || setBL || setCL || setDL || setEL;
    const anySetupS = setAS || setBS || setCS || setDS || setES;

    const goLong = m5AtrOk && !buyDirLockedBySl && anySetupL && m1TrigL;
    const goShort = !goLong && m5AtrOk && !sellDirLockedBySl && anySetupS && m1TrigS;

    if (!goLong && !goShort) {
      return res.status(200).json({
        status: "SCANNING_5_MOTOR_TP6_1SL_10M_10BAR",
        activeLockedWaves: activeBaseSignals.length,
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        lotSize: LOT_SIZE,
        tpDollar: TP_DOLLAR,
        m15AllowL,
        m15AllowS,
        m15Rsi: parseFloat(r14_15[L15].toFixed(1)),
        m15Adx: parseFloat(m15AdxNow.toFixed(1)),
        m5Atr: parseFloat(m5AtrNow.toFixed(2)),
        m5Adx: parseFloat(m5AdxNow.toFixed(1)),
        m1Rsi: parseFloat(r14_1[L1].toFixed(1)),
        buyDirLockedBySl,
        sellDirLockedBySl,
        mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR"
      });
    }

    // =========================================================================
    // MODÜL 3: M1 MUMUNU KİLİTLE, SİNYALİ KAYDET VE DOĞRUDAN VPS'E DÖNDÜR
    // =========================================================================
    const isBuy = goLong;
    const entry = isBuy ? goldData.ask : goldData.bid;
    const dynSlDist = parseFloat(Math.min(MAX_SL_DOLLAR, Math.max(MIN_SL_DOLLAR, ATR_MULT_SL * m5AtrNow)).toFixed(2));

    let setupType = isBuy ? "M5_PULLBACK_LONG" : "M5_PULLBACK_SHORT";
    let engineModule = "MOTOR_B_M5_PB";
    let titleTag = "MOTOR B: M5 PULLBACK + M1 SNIPER";

    if (isBuy ? setDL : setDS) {
      setupType = isBuy ? "M15_ANA_DONUS_LONG" : "M15_ANA_DONUS_SHORT";
      engineModule = "MOTOR_D_M15_REV";
      titleTag = "MOTOR D: M15 ANA DÖNÜŞ + M1 SNIPER";
    } else if (isBuy ? setAL : setAS) {
      setupType = isBuy ? "M5_DONUS_LONG" : "M5_DONUS_SHORT";
      engineModule = "MOTOR_A_M5_REV";
      titleTag = "MOTOR A: M5 İKİLİ DÖNÜŞ + M1 SNIPER";
    } else if (isBuy ? setCL : setCS) {
      setupType = isBuy ? "M5_EMA9_SORF_LONG" : "M5_EMA9_SORF_SHORT";
      engineModule = "MOTOR_C_EMA9_SURF";
      titleTag = "MOTOR C: GÜÇLÜ TREND EMA9 SÖRFÜ";
    } else if (isBuy ? setEL : setES) {
      setupType = isBuy ? "M1_ARA_DALGA_LONG" : "M1_ARA_DALGA_SHORT";
      engineModule = "MOTOR_E_M1_SUBWAVE";
      titleTag = "MOTOR E: M1 ARA DALGA AVCISI";
    }

    const newSignal = {
      id: `gold_${Date.now()}`,
      symbol: MT5_SYMBOL,
      source: goldData.source,
      engineModule,
      setupType,
      direction: isBuy ? "BUY" : "SELL",
      lotSize: LOT_SIZE,
      isPyramid: false,
      pyramidStage: 0,
      pyramidLevels: PYRAMID_LEVELS,
      entry: parseFloat(entry.toFixed(2)),
      tpDist: TP_DOLLAR,
      slDist: dynSlDist,
      tp: parseFloat((isBuy ? entry + TP_DOLLAR : entry - TP_DOLLAR).toFixed(2)),
      sl: parseFloat((isBuy ? entry - dynSlDist : entry + dynSlDist).toFixed(2)),
      stepLocks: STEP_LOCKS,
      trailStart: TRAIL_START,
      trailGap: TRAIL_GAP,
      tightTrailStart: TIGHT_TRAIL_START,
      tightTrailGap: TIGHT_TRAIL_GAP,
      maxHoldMinutes: MAX_HOLD_MINUTES,
      m5Atr: parseFloat(m5AtrNow.toFixed(2)),
      m5Ema20: parseFloat(e20_5[L5].toFixed(2)),
      m15Ema50: parseFloat(e50_15[L15].toFixed(2)),
      m15Adx: parseFloat(m15AdxNow.toFixed(1)),
      rsiM15: parseFloat(r14_15[L15].toFixed(1)),
      rsiM5: parseFloat(r14_5[L5].toFixed(1)),
      rsiM1: parseFloat(r14_1[L1].toFixed(1)),
      signalCandleTime: c1.time,
      status: "OPEN",
      vpsExecuted: false,
      createdAt: Date.now()
    };

    await Promise.all([
      fetch(`${FIREBASE_BASE_URL}/last_signal_candle_ts.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(c1.time)
      }),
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

    const expectedSlUsd = (dynSlDist * LOT_SIZE * 100).toFixed(0);
    const expectedTpUsd = (TP_DOLLAR * LOT_SIZE * 100).toFixed(0);
    const waveBadge = activeBaseSignals.length > 0 ? " (2. EŞZAMANLI DALGA)" : "";

    const entryMsg =
      `🏆 <b>XAUUSD (GOLD) | ${titleTag}${waveBadge}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 LONG (BUY)' : '🔴 SHORT (SELL)'} (${setupType})\n` +
      `🧭 <b>MTF Güç:</b> ADX15: <code>${newSignal.m15Adx}</code> | ATR5: <code>$${newSignal.m5Atr.toFixed(2)}</code> | ADX5: <code>${m5AdxNow.toFixed(1)}</code>\n` +
      `⚡ <b>M1 Tetik:</b> RSI1: <code>${newSignal.rsiM1}</code> | Gövde: <code>$${body1.toFixed(2)}</code> ✓\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code> (${LOT_SIZE.toFixed(2)} Lot)\n` +
      `🎯 <b>Sabit TP (+$${TP_DOLLAR.toFixed(2)}):</b> <code>$${newSignal.tp.toFixed(2)}</code> (+$${expectedTpUsd})\n` +
      `🛑 <b>Dinamik SL (-$${dynSlDist.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code> (-$${expectedSlUsd})\n` +
      `🚫 <b>Piramit:</b> <code>Kapalı (Tek Sabit TP Modu)</code>\n` +
      `🛡️ <b>Ultra V3 Zırh:</b> <code>1SL->10dk/10mum + Yön Kilidi | 07:45-14 & 17:45-22 Kalkan</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü sabit +$${TP_DOLLAR.toFixed(0)} TP ve 10 mum stop soğuması modunda!</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "XM_5_MOTOR_TP6_1SL_10M_10BAR",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
