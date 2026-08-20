import * as vscode from "vscode";
import {
  NavBrainIndex,
  NavBrainVectorIndex,
  NavBrainVectorManifest,
} from "./navBrainTypes";

const INDEX_FILE_NAME = "navbrain-index.json";
const VECTOR_MANIFEST_FILE_NAME = "navbrain-vectors.json";
const VECTOR_FILE_NAME = "navbrain-vectors.bin";

export class NavBrainStore {
  constructor(private readonly storageUri: vscode.Uri) {}

  async load(): Promise<NavBrainIndex | undefined> {
    const indexUri = this.getIndexUri();

    try {
      const content = await vscode.workspace.fs.readFile(indexUri);
      return JSON.parse(Buffer.from(content).toString("utf8")) as NavBrainIndex;
    } catch {
      return undefined;
    }
  }

  async save(index: NavBrainIndex): Promise<void> {
    await vscode.workspace.fs.createDirectory(this.storageUri);

    await vscode.workspace.fs.writeFile(
      this.getIndexUri(),
      Buffer.from(JSON.stringify(index, null, 2), "utf8"),
    );
  }

  async loadVectors(): Promise<NavBrainVectorIndex | undefined> {
    try {
      const manifestContent = await vscode.workspace.fs.readFile(
        this.getVectorManifestUri(),
      );
      const vectorContent = await vscode.workspace.fs.readFile(
        this.getVectorUri(),
      );
      const manifest = JSON.parse(
        Buffer.from(manifestContent).toString("utf8"),
      ) as NavBrainVectorManifest;
      const expectedLength = manifest.chunkIds.length * manifest.dimension;

      if (vectorContent.byteLength % Float32Array.BYTES_PER_ELEMENT !== 0) {
        return undefined;
      }

      const alignedVectorBytes = new Uint8Array(vectorContent.byteLength);
      alignedVectorBytes.set(vectorContent);
      const vectorView = new Float32Array(alignedVectorBytes.buffer);

      if (vectorView.length !== expectedLength) {
        return undefined;
      }

      return {
        manifest,
        vectors: new Float32Array(vectorView),
      };
    } catch {
      return undefined;
    }
  }

  async saveVectors(vectorIndex: NavBrainVectorIndex): Promise<void> {
    await vscode.workspace.fs.createDirectory(this.storageUri);

    await vscode.workspace.fs.writeFile(
      this.getVectorManifestUri(),
      Buffer.from(JSON.stringify(vectorIndex.manifest, null, 2), "utf8"),
    );

    await vscode.workspace.fs.writeFile(
      this.getVectorUri(),
      Uint8Array.from(
        new Uint8Array(
          vectorIndex.vectors.buffer,
          vectorIndex.vectors.byteOffset,
          vectorIndex.vectors.byteLength,
        ),
      ),
    );
  }

  async getVectorState(): Promise<"missing" | "readable" | "unreadable"> {
    const hasFiles = await this.hasVectorFiles();

    if (!hasFiles) {
      return "missing";
    }

    const vectorIndex = await this.loadVectors();

    return vectorIndex ? "readable" : "unreadable";
  }

  async hasVectorFiles(): Promise<boolean> {
    try {
      await vscode.workspace.fs.stat(this.getVectorManifestUri());
      await vscode.workspace.fs.stat(this.getVectorUri());
      return true;
    } catch {
      return false;
    }
  }

  private getIndexUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, INDEX_FILE_NAME);
  }

  private getVectorManifestUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, VECTOR_MANIFEST_FILE_NAME);
  }

  private getVectorUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageUri, VECTOR_FILE_NAME);
  }
}
