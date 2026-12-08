export const config = {
  maxDuration: 15
};

export default async function handler(req, res) {
  try {
    const FIREBASE_BASE_URL = "https://mineora-web-default-rtdb.firebaseio.com";
    const feedRes = await fetch(`${FIREBASE_BASE_URL}/mt5_live_feed.json`);
    const feed = (await feedRes.json()) || {};

    const bid = Number(feed.bid) || 0;
    const ask = Number(feed.ask) || 0;
    const spread = bid && ask ? parseFloat((ask - bid).toFixed(2)) : 0;
    const ageSec = feed.updatedAt ? Math.round((Date.now() - Number(feed.updatedAt)) / 1000) : null;

    // SALT-OKUNUR İZLEME MODU: Sinyal üretmez, Firebase'e yazmaz, Telegram mesajı atmaz.
    return res.status(200).json({
      status: "PASSIVE_MONITOR_ONLY",
      vercelSignalEngine: "DISABLED_NO_CONFLICT",
      activeExecutionEngine: "VPS_LOCAL_PYTHON_AI_MONSTER",
      mode: feed.mode || "AI_MONSTER_6MOTOR_4SLOT_TP6_030L",
      lotSize: 0.30,
      tpDollar: 6.00,
      openSlots: feed.openSlots ?? 0,
      maxSlots: 4,
      aiThreshold: feed.aiThreshold ?? null,
      bid,
      ask,
      spread,
      feedAgeSec: ageSec
    });
  } catch (error) {
    return res.status(200).json({
      status: "PASSIVE_MONITOR_ERROR",
      vercelSignalEngine: "DISABLED_NO_CONFLICT",
      error: error.message
    });
  }
}
