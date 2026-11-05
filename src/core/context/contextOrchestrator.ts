import { ModelIntent } from "../modelRouter";
import {
  buildWorkspaceAttachmentContext,
  WorkspaceAttachment,
} from "../workspaceAttachments";
import { shouldRetrieveNavBrainContext } from "../navBrain/navBrainIntent";
import {
  buildRepositoryReferenceBlock,
  ContextReferenceSource,
} from "./contextSources";
import { buildRepoMapContext } from "./repoMap";

export interface ContextOrchestratorRequest {
  content: string;
  intent: ModelIntent;
  attachments: WorkspaceAttachment[];
  includeRepoMap: boolean;
  deferNavBrainToTools?: boolean;
  signal: AbortSignal;
}

export interface ContextOrchestratorResult {
  sources: ContextReferenceSource[];
  repositoryReferences?: string;
  navBrainRequested: boolean;
}

export interface ContextOrchestratorHost {
  getNavBrainContext(content: string): Promise<string | undefined>;
  getProjectMemoryContext(options: {
    includeRecentTasks: boolean;
  }): Promise<string | undefined>;
  startStage(kind: "retrieval" | "context", label: string): Promise<void>;
  finishStage(detail: string): Promise<void>;
  measure<T>(
    stage: "retrieval" | "attachments" | "context",
    task: () => Promise<T>,
  ): Promise<T>;
}

export class ContextOrchestrator {
  constructor(private readonly host: ContextOrchestratorHost) {}

  async prepare(
    request: ContextOrchestratorRequest,
  ): Promise<ContextOrchestratorResult> {
    throwIfCanceled(request.signal);
    const shouldRetrieve = !request.deferNavBrainToTools &&
      (Boolean(request.attachments.length) ||
        shouldRetrieveNavBrainContext(request.content, request.intent));
    let navBrainContext: string | undefined;

    if (shouldRetrieve) {
      await this.host.startStage(
        "retrieval",
        "Buscando referencias no NavBrain...",
      );
      navBrainContext = await this.host.measure(
        "retrieval",
        () => this.host.getNavBrainContext(request.content),
      );
      throwIfCanceled(request.signal);
      await this.host.finishStage(
        navBrainContext
          ? "Referencias relacionadas encontradas"
          : "Nenhuma referencia adicional encontrada",
      );
    }

    let attachmentContext: string | undefined;

    if (request.attachments.length) {
      await this.host.startStage(
        "context",
        `Lendo ${request.attachments.length} item(ns) anexado(s)...`,
      );
      attachmentContext = await this.host.measure(
        "attachments",
        () => buildWorkspaceAttachmentContext(request.attachments),
      );
      throwIfCanceled(request.signal);
      await this.host.finishStage(
        `${request.attachments.length} item(ns) validado(s) no workspace`,
      );
    }

    let repoMapContext: string | undefined;

    if (request.includeRepoMap) {
      await this.host.startStage(
        "context",
        "Mapeando estrutura do repositorio...",
      );
      repoMapContext = await this.host.measure(
        "context",
        () => buildRepoMapContext(),
      );
      throwIfCanceled(request.signal);
      await this.host.finishStage(
        repoMapContext
          ? "RepoMap preparado"
          : "RepoMap indisponivel para este workspace",
      );
    }

    const includeRecentTasks = shouldIncludeRecentTaskMemory(request.content);
    const shouldIncludeProjectMemory = request.intent !== "chat" ||
      includeRecentTasks;
    const projectMemoryContext = shouldIncludeProjectMemory
      ? await this.host.measure(
        "context",
        () => this.host.getProjectMemoryContext({ includeRecentTasks }),
      )
      : undefined;
    throwIfCanceled(request.signal);

    const sources: ContextReferenceSource[] = [
      // What the user attached comes first, so a clipped context keeps it.
      {
        id: "attachments",
        provenanceId: "ctx.attachments.v1",
        label: "Workspace Attachments",
        content: attachmentContext,
      },
      {
        id: "repoMap",
        provenanceId: "ctx.repoMap.v1",
        label: "RepoMap",
        content: repoMapContext,
      },
      {
        id: "navBrain",
        provenanceId: "ctx.navBrain.v1",
        label: "NavBrain References",
        content: navBrainContext,
      },
      {
        id: "projectMemory",
        provenanceId: "ctx.projectMemory.v1",
        label: "ProjectMemory",
        content: projectMemoryContext,
      },
    ];

    return {
      sources,
      repositoryReferences: buildRepositoryReferenceBlock(sources),
      navBrainRequested: shouldRetrieve,
    };
  }
}

function throwIfCanceled(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Request canceled.");
  }
}

function shouldIncludeRecentTaskMemory(content: string): boolean {
  const normalized = content
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

  return /\b(continue|continuar|retomar|resume|last|ultimo|ultima|previous|anterior|historico|history|chat passado|conversa passada|onde paramos|where were we)\b/.test(
    normalized,
  );
}
