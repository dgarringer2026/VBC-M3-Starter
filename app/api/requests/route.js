import { getAllRequests, createRequest, validateNewRequest } from "../../../lib/requests";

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
    const { error, fields } = validateNewRequest(body);
    if (error) {
      return Response.json({ error }, { status: 400 });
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
