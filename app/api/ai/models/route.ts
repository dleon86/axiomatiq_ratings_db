import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { AiTaskKey, getResolvedModelsForTask } from "@/lib/ai-models";

const VALID_TASKS: AiTaskKey[] = ["discover", "research", "audit"];

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawTask = searchParams.get("task") || "research";
  const task: AiTaskKey = VALID_TASKS.includes(rawTask as AiTaskKey)
    ? (rawTask as AiTaskKey)
    : "research";

  try {
    const data = await getResolvedModelsForTask(task);
    return NextResponse.json(data);
  } catch (error) {
    console.error("Error resolving AI models:", error);
    return NextResponse.json({ error: "Failed to load AI models" }, { status: 500 });
  }
}
