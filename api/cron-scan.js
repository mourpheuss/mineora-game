export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & XM GLOBAL MT5 PARAMETRELERİ (93-XM V5.0)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";                     // XM GLOBAL MT5 SEMBOL ADI
    const LOT_SIZE = 0.15;                         // 0.30 LOT (İstersen 0.20'ye düşürebilirsin)
    const TP_DOLLAR = 5.00;                        // HEDEF TAKE-PROFIT (+$5.00)
    const SL_DOLLAR = 10.00;                       // SABİT STOP-LOSS (-$10.00)
    const MAX_ALLOWED_SPREAD = 0.80;               // MAKS. İZİN VERİLEN CANLI XM SPREAD ($0.80)

    // 60 DK KANAL + MOMENTUM + DİP/TEPE DUVAR KALKANLARI (05:46 & 08:52 STOP ÖNLEYİCİ)
    const MIN_ROOM_TO_EXTREME = 6.50;              // 45 DK DİP/TEPE DUVARINA EN AZ $6.50 AÇIK ALAN ŞARTI
    const MAX_SELL_LOWER_Z = -0.85;                // KANAL ALT BANDINDA (Z <= -0.85) SELL YASAK!
    const MAX_BUY_UPPER_Z = 0.85;                  // KANAL ÜST BANDINDA (Z >= +0.85) BUY YASAK!
    const MIN_CHANNEL_STD = 1.60;                  // 60 DK KANAL DARSA (YATAY TESTERE) İŞLEM AÇMA
    const MIN_MACRO_EMA_GAP = 1.80;                // EMA 60 İLE EMA 200 ARASI EN AZ $1.80 NET TREND AÇIKLIĞI
    const MIN_EMA_SLOPE = 0.22;                    // 8 BARDA EN AZ $0.22 EMA 60 EĞİMİ

    // 15M ANA HAVUZ & 60M KANAL BANDI DÖNÜŞ PARAMETRELERİ
    const MIN_WICK_RATIO_MAIN = 0.45;              // EN AZ %45 KURUMSAL REDDETME FİTİLİ
    const MIN_WICK_PENETRATION = 0.30;             // KUTU DIŞINA EN AZ $0.30 NET İĞNE TAŞMASI
    const MIN_REJECTION_CLOSE_BUF = 0.15;          // KUTU İÇİNE EN AZ $0.15 GÖVDE DÖNÜŞÜ
    const MIN_BOX_RANGE_MAIN = 1.80;               // 15 DK HAVUZ MİN. KUTU GENİŞLİĞİ ($1.80)
    const MAX_SLIP_FROM_CLOSE = 1.35;              // MUM KAPANIŞINDAN MAKS. $1.35 SAPMA
    const BAND_Z_TRIGGER = 1.45;                   // 60M KANAL ÜST/ALT BANDINDAN TREND YÖNÜ DÖNÜŞ EŞİĞİ

    const SIGNAL_COOLDOWN_MS = 6 * 60 * 1000;      // SİNYALLER ARASI 6 DK SOĞUMA SÜRESİ
    const SINGLE_SL_COOLDOWN_MS = 25 * 60 * 1000;  // TEK SL SONRASI 25 DK V-DÖNÜŞ BEKLEME MOLASI
    const DOUBLE_SL_COOLDOWN_MS = 90 * 60 * 1000;  // ÜST ÜSTE 2 SL SONRASI 90 DK TAM KORUMA MOLASI
    const MAX_WINDOW_GAP_MS = 30 * 60 * 1000;      // PAZARTESİ / GECE AÇILIŞ GAP KUTUSU KORUMASI
    const MAX_FEED_STALE_MS = 35 * 1000;           // XM VERİSİ 35 SN'DEN ESKİYSE BEKLE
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

    function calculateEMAArray(closes, period) {
      const out = new Array(closes.length).fill(0);
      if (closes.length === 0) return out;
      const k = 2 / (period + 1);
      out[0] = closes[0];
      for (let i = 1; i < closes.length; i++) {
        out[i] = closes[i] * k + out[i - 1] * (1 - k);
      }
      return out;
    }

    function calculateChannel60(candles) {
      const slice = candles.slice(-60);
      const closes = slice.map(c => c.close);
      const mean = closes.reduce((a, b) => a + b, 0) / closes.length;
      const variance = closes.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / closes.length;
      const std = Math.max(Math.sqrt(variance), 0.30);
      return { mid: mean, std, upper: mean + 2 * std, lower: mean - 2 * std };
    }

    function calculateCCI20(candles) {
      if (candles.length < 21) return { prev: 0, curr: 0 };
      function cciAt(endIdx) {
        const sub = candles.slice(endIdx - 20, endIdx);
        const tps = sub.map(c => (c.high + c.low + c.close) / 3);
        const sma = tps.reduce((a, b) => a + b, 0) / 20;
        const mad = tps.reduce((a, b) => a + Math.abs(b - sma), 0) / 20;
        return (tps[19] - sma) / Math.max(0.015 * mad, 0.01);
      }
      return { prev: cciAt(candles.length - 1), curr: cciAt(candles.length) };
    }

    function calculateMACD(closes) {
      const ema12 = calculateEMAArray(closes, 12);
      const ema26 = calculateEMAArray(closes, 26);
      const macdLine = closes.map((_, i) => ema12[i] - ema26[i]);
      const sigLine = calculateEMAArray(macdLine, 9);
      const hist = macdLine.map((v, i) => v - sigLine[i]);
      const n = hist.length;
      return {
        histCurr: hist[n - 1] || 0,
        histPrev: hist[n - 2] || 0,
        ema12Curr: ema12[n - 1] || 0,
        ema26Curr: ema26[n - 1] || 0
      };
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
          if (!s || !s.createdAt) return false;
          if (s.status === 'SKIPPED_BY_BRIDGE') return false;
          return formatTrDateKey(getTurkeyDateObj(s.createdAt)) === reportDateKey;
        });

        let tpCount = 0;
        let slCount = 0;
        let openCount = 0;
        let totalDollarMove = 0;
        let totalNetUsd = 0;

        for (const s of daySignals) {
          const sigLot = s.lotSize || LOT_SIZE;
          if (s.status === 'TP_HIT') {
            tpCount++;
            const move = s.realizedDollar || TP_DOLLAR;
            totalDollarMove += move;
            totalNetUsd += move * sigLot * 100;
          } else if (s.status === 'SL_HIT') {
            slCount++;
            const move = s.realizedDollar || -SL_DOLLAR;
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
          `🎯 <b>Başarılı (TP):</b> ${tpCount} Adet\n` +
          `🛑 <b>Stop-Loss (SL):</b> ${slCount} Adet\n` +
          `⏳ <b>Açık Kalan:</b> ${openCount} Adet\n` +
          `📈 <b>Başarı Oranı:</b> %${winRate}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `💰 <b>Net Ons Hareketi:</b> <b>${signPrefix}$${totalDollarMove.toFixed(2)}</b>\n` +
          `💵 <b>Net Lot Karşılığı (${LOT_SIZE.toFixed(2)} Lot):</b> <b>${totalNetUsd >= 0 ? '+' : ''}$${totalNetUsd.toFixed(2)}</b>\n` +
          `⚡ <i>Sistem 24 saat kesintisiz taramaya devam etmektedir.</i>`;

        await sendTelegramAlert(summaryMsg);
      }
    }

    // =========================================================================
    // 2. HAFTA SONU PİYASA KAPALI KONTROLÜ
    // =========================================================================
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      return res.status(200).json({ status: "WEEKEND_CLOSED", message: "Hafta sonu altın piyasası kapalı." });
    }

    const isNightThinHours = hourDec < 7.5; // 00:00 - 07:30 TR sığ Asya saatleri (ekstra seçici kalkan)
    const isFridayCloseLock = (dayOfWeek === 5 && hourDec >= 22.5);

    // =========================================================================
    // 3. DOĞRUDAN XM GLOBAL MT5 CANLI FİYAT VE M1 MUM VERİSİ (VPS BRIDGE)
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
      return res.status(200).json({
        status: "WAITING_XM_MT5_FEED",
        message: "VPS mt5_bridge.py üzerinden XM Global MT5 mum verisi bekleniyor."
      });
    }

    if (goldData.stale) {
      return res.status(200).json({
        status: "STALE_XM_MT5_FEED",
        ageSec: goldData.ageSec,
        message: `XM MT5 verisi ${goldData.ageSec} saniyedir güncellenmedi; VPS mt5_bridge.py kontrol edilmeli.`
      });
    }

    // =========================================================================
    // 4. FIREBASE ÜZERİNDEN AÇIK SİNYALLERİ ÇEK
    // =========================================================================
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
    } catch (e) {
      goldSignals = {};
      lastSignalTimestamp = 0;
    }

    // =========================================================================
    // MODÜL 1: XM GLOBAL MT5 GERÇEK TP VE SL DENETLEYİCİSİ
    // =========================================================================
    async function evaluateOpenGoldSignals(xmData) {
      let openCount = 0;

      for (const [sigKey, sig] of Object.entries(goldSignals)) {
        if (!sig || sig.status !== 'OPEN') continue;

        if (sig.vpsExecuted === true && sig.mt5Status && sig.mt5Status !== 'EXECUTED') {
          sig.status = 'SKIPPED_BY_BRIDGE';
          sig.closedAt = Date.now();
          await patchFirebaseSignal(sigKey, { status: 'SKIPPED_BY_BRIDGE', closedAt: sig.closedAt });
          continue;
        }

        if (sig.vpsExecuted === false && sig.createdAt && (Date.now() - sig.createdAt) > 90000) {
          sig.status = 'SKIPPED_BY_BRIDGE';
          sig.closedAt = Date.now();
          await patchFirebaseSignal(sigKey, { status: 'SKIPPED_BY_BRIDGE', closedAt: sig.closedAt });
          continue;
        }

        openCount++;

        const isBuy = sig.direction === 'BUY';
        const isExecutedOnMt5 = (sig.vpsExecuted === true && sig.mt5Status === 'EXECUTED');
        const entryRef = Number(sig.mt5EntryPrice || sig.entry);
        const closeCheckPrice = isBuy ? xmData.bid : xmData.ask;
        const diffDollar = isBuy ? (closeCheckPrice - entryRef) : (entryRef - closeCheckPrice);

        const targetTp = sig.tp ? Math.abs(sig.tp - sig.entry) : TP_DOLLAR;
        const targetSl = sig.sl ? Math.abs(sig.sl - sig.entry) : SL_DOLLAR;

        const isClosedOnMt5 = sig.mt5Closed === true;
        const realizedMove = isClosedOnMt5 && sig.mt5RealizedDollar !== undefined
          ? Number(sig.mt5RealizedDollar)
          : diffDollar;
        const finalExitPrice = isClosedOnMt5 && sig.mt5ClosePrice
          ? Number(sig.mt5ClosePrice)
          : closeCheckPrice;

        const fallbackTpHit = !isExecutedOnMt5 ? (diffDollar >= targetTp) : (diffDollar >= targetTp + 0.35);
        const fallbackSlHit = !isExecutedOnMt5 ? (diffDollar <= -targetSl) : (diffDollar <= -targetSl - 0.35);

        if ((isClosedOnMt5 && realizedMove > 0) || fallbackTpHit) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          sig.status = 'TP_HIT';
          sig.exitPrice = finalExitPrice;
          sig.closedAt = closedAtNow;
          sig.realizedDollar = cleanRealized;

          const usedLot = sig.lotSize || LOT_SIZE;
          const estNetUsd = sig.mt5ProfitUsd !== undefined
            ? Number(sig.mt5ProfitUsd).toFixed(2)
            : (cleanRealized * usedLot * 100).toFixed(2);

          const tpMsg =
            `🎯 <b>XAUUSD (GOLD) | TP GELDİ (+$${targetTp.toFixed(2)})</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 BUY (LONG)' : '🔴 SELL (SHORT)'}\n` +
            `💵 <b>XM Giriş Fiyatı:</b> <code>$${entryRef.toFixed(2)}</code>\n` +
            `🏁 <b>XM TP Kapanış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
            `💰 <b>Kazanç:</b> <b>+$${Math.abs(cleanRealized).toFixed(2)} Ons</b> (${usedLot.toFixed(2)} Lot: <b>+$${estNetUsd}</b>)\n` +
            `✅ <i>XM Global MT5 üzerinde hedef başarıyla tamamlandı!</i>`;

          await sendTelegramAlert(tpMsg);
          await patchFirebaseSignal(sigKey, {
            status: 'TP_HIT',
            exitPrice: finalExitPrice,
            closedAt: closedAtNow,
            realizedDollar: cleanRealized
          });
          openCount--;
          continue;
        }

        if ((isClosedOnMt5 && realizedMove <= 0) || fallbackSlHit) {
          const closedAtNow = Date.now();
          const cleanRealized = parseFloat(realizedMove.toFixed(2));
          sig.status = 'SL_HIT';
          sig.exitPrice = finalExitPrice;
          sig.closedAt = closedAtNow;
          sig.realizedDollar = cleanRealized;

          const usedLot = sig.lotSize || LOT_SIZE;
          const estLossUsd = sig.mt5ProfitUsd !== undefined
            ? Math.abs(Number(sig.mt5ProfitUsd)).toFixed(2)
            : Math.abs(cleanRealized * usedLot * 100).toFixed(2);

          const slMsg =
            `🛑 <b>XAUUSD (GOLD) | SL GELDİ (-$${targetSl.toFixed(2)})</b>\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 BUY (LONG)' : '🔴 SELL (SHORT)'}\n` +
            `💵 <b>XM Giriş Fiyatı:</b> <code>$${entryRef.toFixed(2)}</code>\n` +
            `📉 <b>XM SL Kapanış:</b> <code>$${finalExitPrice.toFixed(2)}</code>\n` +
            `💸 <b>Zarar:</b> <b>-$${Math.abs(cleanRealized).toFixed(2)} Ons</b> (${usedLot.toFixed(2)} Lot: <b>-$${estLossUsd}</b>)\n` +
            `🛡️ <i>XM Global MT5 stop tetiklendi; koruma kalkanı devrede.</i>`;

          await sendTelegramAlert(slMsg);
          await patchFirebaseSignal(sigKey, {
            status: 'SL_HIT',
            exitPrice: finalExitPrice,
            closedAt: closedAtNow,
            realizedDollar: cleanRealized
          });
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
        if (freshState && freshState.signals) {
          goldSignals = freshState.signals;
        }
        if (!freshData || freshData.stale) continue;

        activeCount = await evaluateOpenGoldSignals(freshData);
        if (activeCount === 0) break;
      }

      if (activeCount > 0) {
        return res.status(200).json({
          status: "TRACKING_XM_MT5_POSITION",
          bid: goldData.bid,
          ask: goldData.ask,
          mode: "24H_XM_CHANNEL_SHIELD_V5_0",
          message: `XM Global MT5 açık pozisyonu +$${TP_DOLLAR.toFixed(2)} TP / -$${SL_DOLLAR.toFixed(2)} SL için canlı izleniyor.`
        });
      }
    }

    // =========================================================================
    // MODÜL 2: V5.0 CHANNEL & MOMENTUM SHIELD (60M KANAL + CCI/MACD + 15M SÜPÜRME)
    // =========================================================================
    if (isFridayCloseLock) {
      return res.status(200).json({
        status: "FRIDAY_CLOSE_LOCK",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_CHANNEL_SHIELD_V5_0"
      });
    }

    const closedSorted = Object.values(goldSignals)
      .filter(s => s && (s.status === 'TP_HIT' || s.status === 'SL_HIT') && s.closedAt)
      .sort((a, b) => b.closedAt - a.closedAt);

    // 1) ÜST ÜSTE 2 SL SONRASI 90 DK TAM KORUMA MOLASI
    if (
      closedSorted.length >= 2 &&
      closedSorted[0].status === 'SL_HIT' &&
      closedSorted[1].status === 'SL_HIT' &&
      (Date.now() - closedSorted[0].closedAt) < DOUBLE_SL_COOLDOWN_MS
    ) {
      return res.status(200).json({
        status: "DOUBLE_SL_PROTECTION_COOLDOWN",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_CHANNEL_SHIELD_V5_0",
        message: "Üst üste 2 SL sonrası ters piyasa dalgasını atlatmak için 90 dk koruma molası aktif."
      });
    }

    // 2) TEK SL SONRASI 25 DK V-DÖNÜŞ SOĞUMA MOLASI
    if (
      closedSorted.length >= 1 &&
      closedSorted[0].status === 'SL_HIT' &&
      (Date.now() - closedSorted[0].closedAt) < SINGLE_SL_COOLDOWN_MS
    ) {
      return res.status(200).json({
        status: "SINGLE_SL_COOLDOWN",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_CHANNEL_SHIELD_V5_0",
        message: "Stop sonrası piyasa yapısının oturması için 25 dk bekleme aktif."
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({
        status: "COOLDOWN",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_CHANNEL_SHIELD_V5_0"
      });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        maxAllowed: MAX_ALLOWED_SPREAD,
        mode: "24H_XM_CHANNEL_SHIELD_V5_0"
      });
    }

    const candles = goldData.candles;
    const sweepCandle = candles[candles.length - 2];
    const prevCandle2 = candles[candles.length - 3];
    const currentCandle = candles[candles.length - 1];

    const windowSpanMs = currentCandle.time - candles[candles.length - 20].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({
        status: "MARKET_OPEN_WARMUP",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_CHANNEL_SHIELD_V5_0"
      });
    }

    const closedCandles = candles.slice(0, candles.length - 1);
    const closesArr = closedCandles.map(c => c.close);
    const ema60Arr = calculateEMAArray(closesArr, 60);
    const ema200Arr = calculateEMAArray(closesArr, 200);

    const ema60 = ema60Arr[ema60Arr.length - 1];
    const ema60Prev = ema60Arr[ema60Arr.length - 9] || ema60;
    const ema200 = ema200Arr[ema200Arr.length - 1];
    const ema200Prev = ema200Arr[ema200Arr.length - 21] || ema200;
    const emaSlope = parseFloat((ema60 - ema60Prev).toFixed(2));
    const ema200Slope = parseFloat((ema200 - ema200Prev).toFixed(2));

    // 60 DK KANAL, 45 DK DESTEK/DİRENÇ DUVARI, CCI(20) VE MACD HESABI
    const ch60 = calculateChannel60(closedCandles);
    const zPrice = parseFloat(((goldData.currentPrice - ch60.mid) / ch60.std).toFixed(2));
    const zHighSweep = (sweepCandle.high - ch60.mid) / ch60.std;
    const zLowSweep = (sweepCandle.low - ch60.mid) / ch60.std;

    const cci = calculateCCI20(closedCandles);
    const macd = calculateMACD(closesArr);

    const last45 = closedCandles.slice(-45);
    const high45m = Math.max(...last45.map(c => c.high));
    const low45m = Math.min(...last45.map(c => c.low));
    const momentum10m = sweepCandle.close - closedCandles[closedCandles.length - 11].close;

    const candleSpan = sweepCandle.high - sweepCandle.low;
    if (candleSpan <= 0 || ch60.std < MIN_CHANNEL_STD) {
      return res.status(200).json({
        status: "LOW_VOLATILITY_RANGE_LOCKED",
        channelStd: parseFloat(ch60.std.toFixed(2)),
        zScore: zPrice,
        mode: "24H_XM_CHANNEL_SHIELD_V5_0"
      });
    }

    const lowerWick = Math.min(sweepCandle.open, sweepCandle.close) - sweepCandle.low;
    const upperWick = sweepCandle.high - Math.max(sweepCandle.open, sweepCandle.close);
    const lowerWickRatio = lowerWick / candleSpan;
    const upperWickRatio = upperWick / candleSpan;

    // MAKRO TREND + KANAL KONUM + TERS V-DÖNÜŞ KALKANLARI
    // BUY Şartları: Net yükseliş trendi + Kanal tavanında değil (z < +0.85) + 45m tepeye yer var + MACD/CCI aşağı çakılmıyor
    const isBuyRegime =
      (ema60 >= ema200 + MIN_MACRO_EMA_GAP) &&
      (emaSlope >= MIN_EMA_SLOPE) &&
      (ema200Slope >= -0.20) &&
      (zPrice <= MAX_BUY_UPPER_Z) &&
      (momentum10m >= -4.50) &&
      (macd.histCurr >= macd.histPrev - 0.08);

    // SELL Şartları: Net düşüş trendi + Kanal dibinde değil (z > -0.85) + 45m dibe yer var + Yukarı V-dönüş yok!
    const isSellRegime =
      (ema60 <= ema200 - MIN_MACRO_EMA_GAP) &&
      (emaSlope <= -MIN_EMA_SLOPE) &&
      (ema200Slope <= 0.20) &&
      (zPrice >= MAX_SELL_LOWER_Z) &&
      (momentum10m <= 4.50) &&
      (macd.histCurr <= macd.histPrev + 0.08);

    const pool15 = candles.slice(candles.length - 17, candles.length - 2);
    const microHigh = Math.max(...pool15.map(c => c.high));
    const microLow = Math.min(...pool15.map(c => c.low));
    const boxRange = microHigh - microLow;

    let newSignal = null;

    // =========================================================================
    // MOTOR A & B: BUY KURULUMU (15M SÜPÜRME VEYA 60M ALT KANAL TREND DÖNÜŞÜ)
    // =========================================================================
    if (isBuyRegime && !isNightThinHours) {
      const entry = goldData.ask;
      const roomToCeiling = high45m - entry;
      const buySlip = entry - sweepCandle.close;
      const isLiveHoldingBuy =
        (currentCandle.low >= sweepCandle.low + lowerWick * 0.50) &&
        (goldData.bid >= currentCandle.open) &&
        (goldData.bid >= sweepCandle.close);

      // Kurulum 1: 15m Ana Likidite Süpürme (İğne EMA 200 altını delmemiş, kanal üstünde şişmemiş)
      const isSweepBuy =
        (boxRange >= MIN_BOX_RANGE_MAIN) &&
        (roomToCeiling >= MIN_ROOM_TO_EXTREME) &&
        (sweepCandle.low <= microLow - MIN_WICK_PENETRATION) &&
        (sweepCandle.close >= microLow + MIN_REJECTION_CLOSE_BUF) &&
        (sweepCandle.close >= sweepCandle.open - 0.15) &&
        (lowerWickRatio >= MIN_WICK_RATIO_MAIN) &&
        isLiveHoldingBuy &&
        (buySlip >= 0 && buySlip <= MAX_SLIP_FROM_CLOSE);

      // Kurulum 2: Yükseliş Trendinde 60m Kanal Alt Bandından CCI + MACD Dönüşü
      const isChannelDipBuy =
        (zLowSweep <= -BAND_Z_TRIGGER) &&
        (sweepCandle.close > sweepCandle.open) &&
        (sweepCandle.close > prevCandle2.high) &&
        (cci.prev <= -90 && cci.curr > cci.prev + 12) &&
        (macd.histCurr > macd.histPrev) &&
        isLiveHoldingBuy &&
        (buySlip >= 0 && buySlip <= MAX_SLIP_FROM_CLOSE);

      if (isSweepBuy || isChannelDipBuy) {
        const setupTag = isChannelDipBuy ? "60M_BAND_DIP" : "15M_SWEEP";
        const wickPct = Math.round(lowerWickRatio * 100);
        const projMove = parseFloat(Math.max(TP_DOLLAR, ch60.upper - entry).toFixed(2));

        newSignal = {
          id: `gold_${Date.now()}`,
          symbol: MT5_SYMBOL,
          source: goldData.source,
          setupType: setupTag,
          direction: "BUY",
          lotSize: LOT_SIZE,
          entry: parseFloat(entry.toFixed(2)),
          tp: parseFloat((entry + TP_DOLLAR).toFixed(2)),
          sl: parseFloat((entry - SL_DOLLAR).toFixed(2)),
          projectedMove: projMove,
          projectedTp: parseFloat((entry + projMove).toFixed(2)),
          isTrendAligned: true,
          ema60: parseFloat(ema60.toFixed(2)),
          ema200: parseFloat(ema200.toFixed(2)),
          channelZ: zPrice,
          emaSlope,
          level: parseFloat(microLow.toFixed(2)),
          wick: parseFloat(sweepCandle.low.toFixed(2)),
          wickPct,
          status: "OPEN",
          vpsExecuted: false,
          createdAt: Date.now()
        };
      }
    }

    // =========================================================================
    // MOTOR A & B: SELL KURULUMU (15M SÜPÜRME VEYA 60M ÜST KANAL TREND DÖNÜŞÜ)
    // =========================================================================
    if (!newSignal && isSellRegime && (!isNightThinHours || zHighSweep >= 1.20)) {
      const entry = goldData.bid;
      const roomToFloor = entry - low45m;
      const sellSlip = sweepCandle.close - entry;
      const isLiveHoldingSell =
        (currentCandle.high <= sweepCandle.high - upperWick * 0.50) &&
        (goldData.bid <= currentCandle.open) &&
        (goldData.bid <= sweepCandle.close);

      // Kurulum 1: 15m Ana Likidite Süpürme (45m dibe en az $6.50 yer var + İğne EMA 60 üstünü delmemiş!)
      const isSweepSell =
        (boxRange >= MIN_BOX_RANGE_MAIN) &&
        (roomToFloor >= MIN_ROOM_TO_EXTREME) &&
        (sweepCandle.high <= ema60 - 0.10) &&
        (sweepCandle.high >= microHigh + MIN_WICK_PENETRATION) &&
        (sweepCandle.close <= microHigh - MIN_REJECTION_CLOSE_BUF) &&
        (sweepCandle.close <= sweepCandle.open + 0.15) &&
        (upperWickRatio >= MIN_WICK_RATIO_MAIN) &&
        isLiveHoldingSell &&
        (sellSlip >= 0 && sellSlip <= MAX_SLIP_FROM_CLOSE);

      // Kurulum 2: Düşüş Trendinde 60m Kanal Üst Bandından (Tepe Düzeltmesinden) CCI + MACD Dönüşü
      const isChannelTopSell =
        (zHighSweep >= BAND_Z_TRIGGER) &&
        (sweepCandle.close < sweepCandle.open) &&
        (sweepCandle.close < prevCandle2.low) &&
        (cci.prev >= 90 && cci.curr < cci.prev - 12) &&
        (macd.histCurr < macd.histPrev) &&
        isLiveHoldingSell &&
        (sellSlip >= 0 && sellSlip <= MAX_SLIP_FROM_CLOSE);

      if (isSweepSell || isChannelTopSell) {
        const setupTag = isChannelTopSell ? "60M_BAND_TOP" : "15M_SWEEP";
        const wickPct = Math.round(upperWickRatio * 100);
        const projMove = parseFloat(Math.max(TP_DOLLAR, entry - ch60.lower).toFixed(2));

        newSignal = {
          id: `gold_${Date.now()}`,
          symbol: MT5_SYMBOL,
          source: goldData.source,
          setupType: setupTag,
          direction: "SELL",
          lotSize: LOT_SIZE,
          entry: parseFloat(entry.toFixed(2)),
          tp: parseFloat((entry - TP_DOLLAR).toFixed(2)),
          sl: parseFloat((entry + SL_DOLLAR).toFixed(2)),
          projectedMove: projMove,
          projectedTp: parseFloat((entry - projMove).toFixed(2)),
          isTrendAligned: true,
          ema60: parseFloat(ema60.toFixed(2)),
          ema200: parseFloat(ema200.toFixed(2)),
          channelZ: zPrice,
          emaSlope,
          level: parseFloat(microHigh.toFixed(2)),
          wick: parseFloat(sweepCandle.high.toFixed(2)),
          wickPct,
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
        ema60: parseFloat(ema60.toFixed(2)),
        ema200: parseFloat(ema200.toFixed(2)),
        channelMid: parseFloat(ch60.mid.toFixed(2)),
        channelZ: zPrice,
        cci20: parseFloat(cci.curr.toFixed(1)),
        macdSlope: parseFloat((macd.histCurr - macd.histPrev).toFixed(3)),
        activeTrend: isBuyRegime ? "BUY_READY" : (isSellRegime ? "SELL_READY" : "CHANNEL_SHIELD_LOCKED"),
        mode: "24H_XM_CHANNEL_SHIELD_V5_0"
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
      `🏆 <b>XAUUSD (GOLD) | XM CHANNEL SHIELD (V5.0)</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 BUY (LONG)' : '🔴 SELL (SHORT)'} (${newSignal.setupType})\n` +
      `📐 <b>60m Kanal Konumu:</b> <code>Z = ${newSignal.channelZ >= 0 ? '+' : ''}${newSignal.channelZ}</code> | <b>Fitil:</b> %${newSignal.wickPct}\n` +
      `📊 <b>EMA 60 / 200:</b> <code>$${newSignal.ema60.toFixed(2)}</code> / <code>$${newSignal.ema200.toFixed(2)}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code>\n` +
      `🎯 <b>Hedef TP (+$${TP_DOLLAR.toFixed(2)}):</b> <code>$${newSignal.tp.toFixed(2)}</code>\n` +
      `🚀 <b>Kanal Menzili (+$${newSignal.projectedMove.toFixed(2)}):</b> <code>$${newSignal.projectedTp.toFixed(2)}</code>\n` +
      `🛑 <b>Stop-Loss (-$${SL_DOLLAR.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot işledi; Kanal & Momentum kalkanı aktiftir.</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "24H_XM_CHANNEL_SHIELD_V5_0",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
