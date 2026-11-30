import { getAllRequests } from "../../../lib/requests";

// Always compute from fresh data; never serve a build-time cached copy.
export const dynamic = "force-dynamic";

// "YYYY-MM" in UTC, so the month boundary doesn't shift with the server's timezone.
function monthKey(isoString) {
  const date = new Date(isoString);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function GET() {
  try {
    const requests = await getAllRequests();

    const open = requests.filter((r) => r.status !== "Complete");
    const urgentOpen = open.filter((r) => r.priority === "Urgent");

    // "This month" means the month of the most recent request in the data,
    // not today's month, so the tile stays meaningful whenever the app runs.
    let completedThisMonth = 0;
    if (requests.length > 0) {
      const latestMs = Math.max(...requests.map((r) => new Date(r.created_at).getTime()));
      const latestMonth = monthKey(new Date(latestMs).toISOString());
      completedThisMonth = requests.filter(
        (r) => r.status === "Complete" && monthKey(r.created_at) === latestMonth
      ).length;
    }

    return Response.json(
      {
        open_requests: open.length,
        urgent_open: urgentOpen.length,
        completed_this_month: completedThisMonth,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("GET /api/summary failed:", error);
    return Response.json(
      { error: "Could not load the summary. Please try again." },
      { status: 500 }
    );
  }
}
