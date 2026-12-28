import { NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import { Donation, Donor } from "@/lib/models";

const PENDING_TIMEOUT_SECONDS = 900;

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await dbConnect();

    const cutoffTime = new Date(Date.now() - PENDING_TIMEOUT_SECONDS * 1000);

    const stalePendingDonations = await Donation.find({
      status: "pending",
      createdAt: { $lt: cutoffTime },
    }).lean();

    if (stalePendingDonations.length === 0) {
      return NextResponse.json({
        message: "No stale pending donations found",
        deleted: 0,
      });
    }

    const donationIds = stalePendingDonations.map((d) => d._id);
    const donorIds = [...new Set(stalePendingDonations.map((d) => String(d.donorId)))];

    await Donation.deleteMany({ _id: { $in: donationIds } });

    for (const donorId of donorIds) {
      const hasOtherDonations = await Donation.exists({ donorId });
      if (!hasOtherDonations) {
        await Donor.findByIdAndDelete(donorId);
      }
    }

    return NextResponse.json({
      message: `Deleted ${stalePendingDonations.length} stale pending donation(s)`,
      deleted: stalePendingDonations.length,
      transactionIds: stalePendingDonations.map((d) => d.transactionId),
    });
  } catch (error) {
    console.error("Cleanup pending donations error:", error);
    return NextResponse.json(
      { error: "Failed to cleanup pending donations" },
      { status: 500 }
    );
  }
}
