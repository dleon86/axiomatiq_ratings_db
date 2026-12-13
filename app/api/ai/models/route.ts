import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { AiTaskKey, getResolvedModelsForTask } from "@/lib/ai-models";
import {
  getAiModelPreferences,
  saveAiModelPreferences,
  type CustomPinnedModel,
} from "@/lib/ai-preferences";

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
  const includeHidden = searchParams.get("includeHidden") === "1";

  try {
    const preferences = await getAiModelPreferences();
    const data = await getResolvedModelsForTask(task, { preferences, includeHidden });
    return NextResponse.json(data);
  } catch (error) {
    console.error("Error resolving AI models:", error);
    return NextResponse.json({ error: "Failed to load AI models" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const hiddenModelIds = Array.isArray(body.hiddenModelIds)
      ? body.hiddenModelIds.map(String)
      : [];
    const customModels = Array.isArray(body.customModels)
      ? (body.customModels as CustomPinnedModel[])
      : [];

    const saved = await saveAiModelPreferences({ hiddenModelIds, customModels });
    return NextResponse.json({ success: true, preferences: saved });
  } catch (error) {
    console.error("Error saving AI model preferences:", error);
    return NextResponse.json({ error: "Failed to save model preferences" }, { status: 500 });
  }
}
