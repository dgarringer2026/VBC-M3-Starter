import { getAllRequests, requestsToCsv } from "../../../lib/requests";

export const dynamic = "force-dynamic";

// The "Export CSV" link above the table. Sends every request, newest first,
// as a file download.
export async function GET() {
  try {
    const requests = await getAllRequests();
    // The leading byte-order mark lets Excel read accented letters and dashes correctly.
    const csv = "﻿" + requestsToCsv(requests);

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="morrowlane-requests.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/export failed:", error);
    return Response.json(
      { error: "Could not export requests. Please try again." },
      { status: 500 }
    );
  }
}
