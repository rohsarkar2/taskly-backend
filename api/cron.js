/**
 * Replacement for the in-process `setInterval` sweeps in scheduler.service.js,
 * which cannot run on Vercel — nothing stays alive between requests. Vercel
 * Cron invokes this endpoint on the schedule declared in vercel.json.
 */
import connectDB from "../backend/src/config/database.js";
import {
  sendDeadlineReminders,
  sendOverdueAlerts,
  sendProjectDeadlineReminders,
} from "../backend/src/services/scheduler.service.js";

export default async function handler(req, res) {
  // Vercel Cron signs its requests with CRON_SECRET. Without this the sweep is
  // a public endpoint anyone can hammer into sending duplicate notifications.
  const expected = process.env.CRON_SECRET;
  if (!expected || req.headers.authorization !== `Bearer ${expected}`) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }

  try {
    await connectDB();

    const [deadlines, overdue, projectDeadlines] = await Promise.all([
      sendDeadlineReminders(),
      sendOverdueAlerts(),
      sendProjectDeadlineReminders(),
    ]);

    console.log(
      `Reminder sweep: ${deadlines} due soon, ${overdue} overdue, ${projectDeadlines} project deadlines`,
    );

    return res.status(200).json({
      success: true,
      message: "Reminder sweep complete",
      data: { deadlines, overdue, projectDeadlines },
    });
  } catch (err) {
    console.error(`Reminder sweep failed: ${err.message}`);
    return res
      .status(500)
      .json({ success: false, message: "Reminder sweep failed" });
  }
}
