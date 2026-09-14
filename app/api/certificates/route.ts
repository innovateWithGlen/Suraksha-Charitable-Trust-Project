import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import dbConnect from "@/lib/mongodb";
import { Certificate, Donation } from "@/lib/models";

// GET /api/certificates - List certificates
export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await dbConnect();

    const { searchParams } = new URL(request.url);
    const donorId = searchParams.get("donorId");
    const donationId = searchParams.get("donationId");
    const search = searchParams.get("search");

    const query: Record<string, unknown> = {};
    if (donorId) query.donorId = donorId;
    if (donationId) query.donationId = donationId;
    if (search) {
      query.$or = [
        { donorName: { $regex: search, $options: "i" } },
        { certificateNumber: { $regex: search, $options: "i" } },
      ];
    }

    const certificates = await Certificate.find(query)
      .select("-pdfBase64")
      .sort({ generatedAt: -1 })
      .lean();

    const donationIds = certificates.map((certificate) => String(certificate.donationId));
    const relatedDonations = await Donation.find({ _id: { $in: donationIds } })
      .select("_id donorEmail transactionId")
      .lean();

    const donationMap = new Map(
      relatedDonations.map((donation) => [String(donation._id), donation])
    );

    const enriched = certificates.map((certificate) => {
      const related = donationMap.get(String(certificate.donationId));
      return {
        ...certificate,
        donorEmail: related?.donorEmail,
        transactionId: related?.transactionId,
        timestamp: certificate.generatedAt,
      };
    });

    return NextResponse.json({ certificates: enriched, total: enriched.length });
  } catch (error) {
    console.error("GET /api/certificates error:", error);
    return NextResponse.json(
      { error: "Failed to fetch certificates" },
      { status: 500 }
    );
  }
}

// DELETE /api/certificates - Delete a certificate
export async function DELETE(request: Request) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await dbConnect();

    const { certificateId } = await request.json();
    if (!certificateId) {
      return NextResponse.json({ error: "Certificate ID is required" }, { status: 400 });
    }

    const certificate = await Certificate.findById(certificateId);
    if (!certificate) {
      return NextResponse.json({ error: "Certificate not found" }, { status: 404 });
    }

    // Reset donation receipt fields
    await Donation.findByIdAndUpdate(certificate.donationId, {
      $unset: {
        receiptGenerated: "",
        receiptSent: "",
        receiptSentAt: "",
        urnUsed: "",
        receiptTimestamp: "",
        certificateUrl: "",
      },
    });

    await Certificate.findByIdAndDelete(certificateId);

    return NextResponse.json({ success: true, message: "Certificate deleted" });
  } catch (error) {
    console.error("DELETE /api/certificates error:", error);
    return NextResponse.json(
      { error: "Failed to delete certificate" },
      { status: 500 }
    );
  }
}
