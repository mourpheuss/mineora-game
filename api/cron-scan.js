export const config = {
  maxDuration: 60
};

export default async function handler(req, res) {
  try {
    // =========================================================================
    // 0. TELEGRAM, FIREBASE & DOĞRUDAN XM GLOBAL MT5 PARAMETRELERİ (93-XM V4.2)
    // =========================================================================
    const TG_BOT_TOKEN = "8682225307:AAHaa-hieKBBluU6uZ2_-OgSPxGR7OwMssE";
    const TG_CHANNEL_ID = "-1004404988937";
    const TG_ADMIN_ID = "6457294906";
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";

    const MT5_SYMBOL = "GOLD";                    // XM GLOBAL MT5 SEMBOL ADI
    const LOT_SIZE = 0.30;                        // 0.30 LOT -> +$150 TP / -$300 SL
    const TP_DOLLAR = 5.00;                       // OPTİMAL HIZLI TAKE-PROFIT (+$5.00)
    const SL_DOLLAR = 10.00;                      // SABİT STOP-LOSS (-$10.00)
    const MAX_ALLOWED_SPREAD = 0.80;              // MAKS. İZİN VERİLEN CANLI XM SPREAD ($0.80)

    // GÜNDÜZ & AKTİF SEANS (07:30 - 23:59 TR) ANA FİLTRELERİ (3-5 NORMAL / 5-7+ AKTİF SİNYAL)
    const MIN_EMA_BUFFER = 1.45;                  // EMA 60 YAPIŞMA KALKANI (EN AZ $1.45 TEMİZ MESAFE)
    const MIN_EMA_SLOPE = 0.16;                   // 8 BARDA EN AZ $0.16 NET EMA 60 EĞİMİ
    const MIN_WICK_RATIO_MAIN = 0.40;             // 15 DK ANA HAVUZ EN AZ %40 LİKİDİTE FİTİLİ
    const MIN_WICK_RATIO_MICRO = 0.46;            // 8 DK TREND DEVAM HAVUZU EN AZ %46 FİTİL
    const MIN_WICK_PENETRATION = 0.28;            // KUTU DIŞINA EN AZ $0.28 NET İĞNE TAŞMASI
    const MIN_REJECTION_CLOSE_BUF = 0.15;         // MUM KAPANIŞI KUTU İÇİNE EN AZ $0.15 DÖNMELİ
    const MIN_BOX_RANGE_MAIN = 1.60;              // 15 DK HAVUZ MİN. KUTU GENİŞLİĞİ ($1.60)
    const MIN_BOX_RANGE_MICRO = 1.35;             // 8 DK HAVUZ MİN. KUTU GENİŞLİĞİ ($1.35)
    const MIN_PROJECTED_MOVE = 2.00;              // SIKIŞIK KUTU KALKANI (HAM MENZİL >= $2.00 - 15M/8M UYUMLU)
    const MAX_SLIP_FROM_CLOSE = 1.50;             // SÜPÜRME MUMU KAPANIŞINDAN MAKS. $1.50 SAPMA
    const MAX_TOTAL_SWEEP_DIST = 6.20;            // AVLANAN SEVİYEDEN MAKS. $6.20 TOPLAM MESAFE

    // GECE SEANSI (00:00 - 07:30 TR) SEÇİCİ KALKAN (02:25 TP'Yİ ALIR, 04:02 STOPLARINI KESER)
    const NIGHT_EMA_BUFFER = 2.10;                // GECE EN AZ $2.10 EMA 60 MESAFESİ
    const NIGHT_EMA_SLOPE = 0.25;                 // GECE EN AZ $0.25 NET EĞİM
    const NIGHT_MIN_WICK_RATIO = 0.48;            // GECE EN AZ %48 GÜÇLÜ FİTİL

    const SIGNAL_COOLDOWN_MS = 4 * 60 * 1000;     // SİNYALLER ARASI 4 DK SOĞUMA SÜRESİ
    const DOUBLE_SL_COOLDOWN_MS = 45 * 60 * 1000; // ÜST ÜSTE 2 SL SONRASI 45 DK TESTERE KİLİDİ
    const MAX_WINDOW_GAP_MS = 30 * 60 * 1000;     // PAZARTESİ / GECE AÇILIŞ GAP KUTUSU KORUMASI (17 TAZE MUM)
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

    function calculateRawExpectedMove(boxRange, wickPct, isNySession) {
      const baseMove = boxRange * 0.75;
      const wickMult = wickPct >= 65 ? 1.25 : 1.05;
      const trendMult = 1.35;
      const sessionMult = isNySession ? 1.30 : 1.00;
      return parseFloat((baseMove * wickMult * trendMult * sessionMult).toFixed(2));
    }

    function predictExpectedMove(boxRange, wickPct, isNySession) {
      const raw = calculateRawExpectedMove(boxRange, wickPct, isNySession);
      return parseFloat(Math.max(TP_DOLLAR, raw).toFixed(2));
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
    // 1. GECE 00:00 GÜNLÜK ÖZET RAPORU (TEK SEFERLİK KİLİT MEKANİZMALI)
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

    const isNySession = hourDec >= 15.0 && hourDec <= 21.0;
    const isNightSession = hourDec < 7.5;
    const isFridayCloseLock = (dayOfWeek === 5 && hourDec >= 22.5);

    // =========================================================================
    // 3. DOĞRUDAN XM GLOBAL MT5 CANLI FİYAT VE M1 MUM VERİSİ (VPS BRIDGE)
    // =========================================================================
    async function fetchXmMt5GoldData() {
      try {
        const feedRes = await fetch(`${FIREBASE_BASE_URL}/mt5_live_feed.json`);
        const feed = await feedRes.json();

        if (!feed || !Array.isArray(feed.candles) || feed.candles.length < 205) {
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
    // MODÜL 1: XM GLOBAL MT5 GERÇEK TP VE SL DENETLEYİCİSİ (HAYALET SİNYAL KORUMALI)
    // =========================================================================
    async function evaluateOpenGoldSignals(xmData) {
      let openCount = 0;

      for (const [sigKey, sig] of Object.entries(goldSignals)) {
        if (!sig || sig.status !== 'OPEN') continue;

        // KÖPRÜ TARAFINDAN ATLANAN / REDDEDİLEN SİNYALLERİ TEMİZLE (SAHTE SL & KİLİT ÖNLEYİCİ)
        if (sig.vpsExecuted === true && sig.mt5Status && sig.mt5Status !== 'EXECUTED') {
          sig.status = 'SKIPPED_BY_BRIDGE';
          sig.closedAt = Date.now();
          await patchFirebaseSignal(sigKey, {
            status: 'SKIPPED_BY_BRIDGE',
            closedAt: sig.closedAt
          });
          continue;
        }

        // KÖPRÜ 90 SANİYEDİR HİÇ İŞLEMEDİYSE ZAMAN AŞIMI TEMİZLİĞİ
        if (sig.vpsExecuted === false && sig.createdAt && (Date.now() - sig.createdAt) > 90000) {
          sig.status = 'SKIPPED_BY_BRIDGE';
          sig.closedAt = Date.now();
          await patchFirebaseSignal(sigKey, {
            status: 'SKIPPED_BY_BRIDGE',
            closedAt: sig.closedAt
          });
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

        // MT5'te emir açıldıysa gerçek kapanışı (`isClosedOnMt5`) esas al; köprü gecikirse +$0.35 güvenlik payıyla yedekle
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
            `🛡️ <i>XM Global MT5 stop tetiklendi; yeni kurulum taranıyor.</i>`;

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

    // =========================================================================
    // NÖBETÇİ MODU: AKTİF SİNYAL VARSA 50 SANİYE BOYUNCA 2.5 SN'DE BİR CANLI SENKRON
    // =========================================================================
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
          mode: "24H_XM_ELITE_SHIELD_V4_2",
          message: `XM Global MT5 açık pozisyonu +$${TP_DOLLAR.toFixed(2)} TP / -$${SL_DOLLAR.toFixed(2)} SL için canlı izleniyor.`
        });
      }
    }

    // =========================================================================
    // MODÜL 2: V4.2 ELITE SHIELD (ÇİFT HAVUZ + ONAYLI MUM + EMA 60/200 KALKANI)
    // =========================================================================
    if (isFridayCloseLock) {
      return res.status(200).json({
        status: "FRIDAY_CLOSE_LOCK",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_ELITE_SHIELD_V4_2",
        message: "Cuma 22:30 sonrası hafta sonu gap koruması nedeniyle yeni işlem açılmıyor."
      });
    }

    // ÜST ÜSTE 2 GERÇEK SL SONRASI 45 DK TESTERE SOĞUMA KALKANI
    const closedSorted = Object.values(goldSignals)
      .filter(s => s && (s.status === 'TP_HIT' || s.status === 'SL_HIT') && s.closedAt)
      .sort((a, b) => b.closedAt - a.closedAt);

    if (
      closedSorted.length >= 2 &&
      closedSorted[0].status === 'SL_HIT' &&
      closedSorted[1].status === 'SL_HIT' &&
      (Date.now() - closedSorted[0].closedAt) < DOUBLE_SL_COOLDOWN_MS
    ) {
      return res.status(200).json({
        status: "DOUBLE_SL_PROTECTION_COOLDOWN",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_ELITE_SHIELD_V4_2",
        message: "Üst üste 2 SL sonrası piyasa testeresini atlatmak için 45 dk koruma molası aktif."
      });
    }

    if (Date.now() - lastSignalTimestamp < SIGNAL_COOLDOWN_MS) {
      return res.status(200).json({
        status: "COOLDOWN",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_ELITE_SHIELD_V4_2",
        message: "Son sinyal sonrası 4 dakikalık soğuma süresi bekleniyor."
      });
    }

    if (goldData.spread > MAX_ALLOWED_SPREAD) {
      return res.status(200).json({
        status: "HIGH_SPREAD_FILTERED",
        spread: goldData.spread,
        maxAllowed: MAX_ALLOWED_SPREAD,
        mode: "24H_XM_ELITE_SHIELD_V4_2"
      });
    }

    const candles = goldData.candles;
    const sweepCandle = candles[candles.length - 2];
    const currentCandle = candles[candles.length - 1];

    // PAZARTESİ / GECE AÇILIŞ GAP KUTUSU KORUMASI: Son 17 mum içinde piyasa kapanış boşluğu varsa taze kutu oluşmasını bekle
    const windowSpanMs = currentCandle.time - candles[candles.length - 17].time;
    if (windowSpanMs > MAX_WINDOW_GAP_MS) {
      return res.status(200).json({
        status: "MARKET_OPEN_WARMUP",
        livePrice: goldData.currentPrice,
        mode: "24H_XM_ELITE_SHIELD_V4_2",
        message: "Piyasa açılışı sonrası hafta sonu/gece gap mumlarının temizlenmesi için 17 taze M1 mumu bekleniyor."
      });
    }

    const closedCandles = candles.slice(0, candles.length - 1);
    const ema60 = calculateEMA(closedCandles, 60);
    const ema60Prev = calculateEMA(closedCandles.slice(0, closedCandles.length - 8), 60);
    const ema200 = calculateEMA(closedCandles, 200);
    const emaSlope = parseFloat((ema60 - ema60Prev).toFixed(2));

    const candleSpan = sweepCandle.high - sweepCandle.low;
    if (candleSpan <= 0) {
      return res.status(200).json({ status: "FLAT_CANDLE", mode: "24H_XM_ELITE_SHIELD_V4_2" });
    }

    const lowerWick = Math.min(sweepCandle.open, sweepCandle.close) - sweepCandle.low;
    const upperWick = sweepCandle.high - Math.max(sweepCandle.open, sweepCandle.close);
    const lowerWickRatio = lowerWick / candleSpan;
    const upperWickRatio = upperWick / candleSpan;

    const reqEmaBuffer = isNightSession ? NIGHT_EMA_BUFFER : MIN_EMA_BUFFER;
    const reqEmaSlope = isNightSession ? NIGHT_EMA_SLOPE : MIN_EMA_SLOPE;

    // EMA 60 & EMA 200 DÜĞÜMLENME / TERS DUVAR KORUMASI
    const isMacroTangled = Math.abs(ema60 - ema200) < 0.80;

    const isBuyTrend =
      !isMacroTangled &&
      (goldData.bid >= ema60 + reqEmaBuffer) &&
      (sweepCandle.close >= ema60 + 0.60) &&
      (emaSlope >= reqEmaSlope) &&
      (ema60 >= ema200 - 1.50);

    const isSellTrend =
      !isMacroTangled &&
      (goldData.ask <= ema60 - reqEmaBuffer) &&
      (sweepCandle.close <= ema60 - 0.60) &&
      (emaSlope <= -reqEmaSlope) &&
      (ema60 <= ema200 + 1.50);

    const pools = [
      {
        tag: "15M_MAIN",
        slice: candles.slice(candles.length - 17, candles.length - 2),
        minBox: MIN_BOX_RANGE_MAIN,
        minWick: isNightSession ? NIGHT_MIN_WICK_RATIO : MIN_WICK_RATIO_MAIN
      },
      {
        tag: "8M_CONT",
        slice: candles.slice(candles.length - 10, candles.length - 2),
        minBox: MIN_BOX_RANGE_MICRO,
        minWick: isNightSession ? NIGHT_MIN_WICK_RATIO : MIN_WICK_RATIO_MICRO
      }
    ];

    let newSignal = null;

    for (const p of pools) {
      if (newSignal) break;
      const microHigh = Math.max(...p.slice.map(c => c.high));
      const microLow = Math.min(...p.slice.map(c => c.low));
      const boxRange = microHigh - microLow;

      if (boxRange < p.minBox) continue;

      // 1) BUY TETİĞİ — GÜÇLÜ ALT FİTİL REDDİ + SAHTE TİK KORUMASI
      if (isBuyTrend) {
        const buySlipFromClose = goldData.ask - sweepCandle.close;
        const buyTotalDist = goldData.ask - microLow;
        const wickPct = Math.round(lowerWickRatio * 100);
        const rawExpected = calculateRawExpectedMove(boxRange, wickPct, isNySession);

        const isLiveBarHoldingBuy =
          (currentCandle.low >= sweepCandle.low + (lowerWick * 0.50)) &&
          (goldData.bid >= currentCandle.open) &&
          (goldData.bid >= sweepCandle.close);

        const isBuySweep =
          (sweepCandle.low <= microLow - MIN_WICK_PENETRATION) &&
          (sweepCandle.close >= microLow + MIN_REJECTION_CLOSE_BUF) &&
          (lowerWickRatio >= p.minWick) &&
          isLiveBarHoldingBuy &&
          (buySlipFromClose >= 0 && buySlipFromClose <= MAX_SLIP_FROM_CLOSE) &&
          (buyTotalDist > 0 && buyTotalDist <= MAX_TOTAL_SWEEP_DIST) &&
          (rawExpected >= MIN_PROJECTED_MOVE);

        if (isBuySweep) {
          const entry = goldData.ask;
          const projectedMove = predictExpectedMove(boxRange, wickPct, isNySession);

          newSignal = {
            id: `gold_${Date.now()}`,
            symbol: MT5_SYMBOL,
            source: goldData.source,
            setupType: p.tag,
            direction: "BUY",
            lotSize: LOT_SIZE,
            entry: parseFloat(entry.toFixed(2)),
            tp: parseFloat((entry + TP_DOLLAR).toFixed(2)),
            sl: parseFloat((entry - SL_DOLLAR).toFixed(2)),
            projectedMove,
            projectedTp: parseFloat((entry + projectedMove).toFixed(2)),
            isTrendAligned: true,
            ema60: parseFloat(ema60.toFixed(2)),
            ema200: parseFloat(ema200.toFixed(2)),
            emaSlope,
            level: parseFloat(microLow.toFixed(2)),
            wick: parseFloat(sweepCandle.low.toFixed(2)),
            wickPct,
            status: "OPEN",
            vpsExecuted: false,
            createdAt: Date.now()
          };
          break;
        }
      }

      // 2) SELL TETİĞİ — GÜÇLÜ ÜST FİTİL REDDİ + SAHTE TİK KORUMASI
      if (isSellTrend) {
        const sellSlipFromClose = sweepCandle.close - goldData.bid;
        const sellTotalDist = microHigh - goldData.bid;
        const wickPct = Math.round(upperWickRatio * 100);
        const rawExpected = calculateRawExpectedMove(boxRange, wickPct, isNySession);

        const isLiveBarHoldingSell =
          (currentCandle.high <= sweepCandle.high - (upperWick * 0.50)) &&
          (goldData.bid <= currentCandle.open) &&
          (goldData.bid <= sweepCandle.close);

        const isSellSweep =
          (sweepCandle.high >= microHigh + MIN_WICK_PENETRATION) &&
          (sweepCandle.close <= microHigh - MIN_REJECTION_CLOSE_BUF) &&
          (upperWickRatio >= p.minWick) &&
          isLiveBarHoldingSell &&
          (sellSlipFromClose >= 0 && sellSlipFromClose <= MAX_SLIP_FROM_CLOSE) &&
          (sellTotalDist > 0 && sellTotalDist <= MAX_TOTAL_SWEEP_DIST) &&
          (rawExpected >= MIN_PROJECTED_MOVE);

        if (isSellSweep) {
          const entry = goldData.bid;
          const projectedMove = predictExpectedMove(boxRange, wickPct, isNySession);

          newSignal = {
            id: `gold_${Date.now()}`,
            symbol: MT5_SYMBOL,
            source: goldData.source,
            setupType: p.tag,
            direction: "SELL",
            lotSize: LOT_SIZE,
            entry: parseFloat(entry.toFixed(2)),
            tp: parseFloat((entry - TP_DOLLAR).toFixed(2)),
            sl: parseFloat((entry + SL_DOLLAR).toFixed(2)),
            projectedMove,
            projectedTp: parseFloat((entry - projectedMove).toFixed(2)),
            isTrendAligned: true,
            ema60: parseFloat(ema60.toFixed(2)),
            ema200: parseFloat(ema200.toFixed(2)),
            emaSlope,
            level: parseFloat(microHigh.toFixed(2)),
            wick: parseFloat(sweepCandle.high.toFixed(2)),
            wickPct,
            status: "OPEN",
            vpsExecuted: false,
            createdAt: Date.now()
          };
          break;
        }
      }
    }

    if (!newSignal) {
      const mainSlice = pools[0].slice;
      const microHigh = Math.max(...mainSlice.map(c => c.high));
      const microLow = Math.min(...mainSlice.map(c => c.low));
      return res.status(200).json({
        status: "SCANNING_XM_MT5_GOLD",
        bid: goldData.bid,
        ask: goldData.ask,
        spread: goldData.spread,
        ema60: parseFloat(ema60.toFixed(2)),
        ema200: parseFloat(ema200.toFixed(2)),
        emaSlope,
        sessionMode: isNightSession ? "NIGHT_SELECTIVE_SHIELD" : "ACTIVE_ELITE_SHIELD",
        activeTrend: isBuyTrend ? "BUY_READY" : (isSellTrend ? "SELL_READY" : "SHIELD_LOCKED"),
        microHigh,
        microLow,
        mode: "24H_XM_ELITE_SHIELD_V4_2"
      });
    }

    // =========================================================================
    // MODÜL 3: SİNYALİ FIREBASE'E YAZ (XM GLOBAL MT5 KÖPRÜSÜ + TELEGRAM)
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
      `🏆 <b>XAUUSD (GOLD) | XM ELITE SHIELD (V4.2)</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🧭 <b>İşlem Yönü:</b> ${isBuy ? '🟢 BUY (LONG)' : '🔴 SELL (SHORT)'} (${newSignal.setupType})\n` +
      `🧱 <b>Avlanan Seviye:</b> <code>$${newSignal.level.toFixed(2)}</code> (İğne: $${newSignal.wick.toFixed(2)} | %${newSignal.wickPct} Fitil)\n` +
      `📊 <b>EMA 60 / 200:</b> <code>$${newSignal.ema60.toFixed(2)}</code> / <code>$${newSignal.ema200.toFixed(2)}</code> (Eğim: ${newSignal.emaSlope >= 0 ? '+' : ''}$${newSignal.emaSlope.toFixed(2)})\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 <b>XM Giriş Fiyatı:</b> <code>$${newSignal.entry.toFixed(2)}</code>\n` +
      `🎯 <b>Hedef TP (+$${TP_DOLLAR.toFixed(2)}):</b> <code>$${newSignal.tp.toFixed(2)}</code>\n` +
      `🚀 <b>Tahmini Menzil (+$${newSignal.projectedMove.toFixed(2)}):</b> <code>$${newSignal.projectedTp.toFixed(2)}</code>\n` +
      `🛑 <b>Stop-Loss (-$${SL_DOLLAR.toFixed(2)}):</b> <code>$${newSignal.sl.toFixed(2)}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🤖 <i>XM Global MT5 köprüsü ${LOT_SIZE.toFixed(2)} Lot hızlı scalp işledi; TP/SL bildirimleri aktiftir.</i>`;

    await sendTelegramAlert(entryMsg);

    return res.status(200).json({
      success: true,
      mode: "24H_XM_ELITE_SHIELD_V4_2",
      signal: newSignal
    });

  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
