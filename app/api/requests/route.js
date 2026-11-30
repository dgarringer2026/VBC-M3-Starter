import { getAllRequests, createRequest } from "../../../lib/requests";

// Always read fresh data; never serve a build-time cached copy.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const requests = await getAllRequests();
    return Response.json({ requests }, { status: 200 });
  } catch (error) {
    console.error("GET /api/requests failed:", error);
    return Response.json(
      { error: "Could not load requests. Please try again." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Request body must be a JSON object." }, { status: 400 });
    }

    const clean = (value) => (typeof value === "string" ? value.trim() : "");
    const fields = {
      requester_name: clean(body.requester_name),
      location: clean(body.location),
      description: clean(body.description),
      priority: clean(body.priority),
    };

    // Basic required-field check. The full validation rules (allowed
    // locations/priorities, 500-character limit) are step 3 of the build path.
    const labels = {
      requester_name: "Requester name",
      location: "Location",
      description: "Description",
      priority: "Priority",
    };
    for (const [key, label] of Object.entries(labels)) {
      if (!fields[key]) {
        return Response.json({ error: `${label} is required.` }, { status: 400 });
      }
    }

    const saved = await createRequest(fields);
    return Response.json({ request: saved }, { status: 201 });
  } catch (error) {
    console.error("POST /api/requests failed:", error);
    return Response.json(
      { error: "Could not save the request. Please try again." },
      { status: 500 }
    );
  }
}
