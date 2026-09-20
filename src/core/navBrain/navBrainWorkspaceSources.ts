import { createHash } from 'crypto';
import * as vscode from 'vscode';
import {
  isNavBrainIndexablePath,
  NAV_BRAIN_EXCLUDE_PATTERN,
  NAV_BRAIN_MAX_FILE_BYTES,
  NAV_BRAIN_MAX_FILES,
} from './navBrainIndexer';
import { NavBrainSourceVersion } from './navBrainTypes';

export interface NavBrainSourceSnapshot extends NavBrainSourceVersion {
  content: string;
}

export interface NavBrainWorkspaceSnapshot {
  workspaceName: string;
  scopeVersion: string;
  sources: NavBrainSourceSnapshot[];
}

export interface NavBrainSourceReader {
  scan(): Promise<NavBrainWorkspaceSnapshot>;
}

export function navBrainFingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function selectNavBrainSources(uris: vscode.Uri[]): vscode.Uri[] {
  // Apply the limit only after canonical ordering; findFiles ordering is not a revision.
  return [...new Map(uris.filter((uri) => isNavBrainIndexablePath(uri.fsPath))
    .map((uri) => [uri.toString(), uri])).values()]
    .sort((a, b) => compareNavBrainKeys(a.toString(), b.toString()))
    .slice(0, NAV_BRAIN_MAX_FILES);
}

export function compareNavBrainKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export class NavBrainWorkspaceSources implements NavBrainSourceReader {
  constructor(private readonly workspace: Pick<
    typeof vscode.workspace, 'workspaceFolders' | 'findFiles' | 'fs' | 'asRelativePath'
  > = vscode.workspace) {}

  async scan(): Promise<NavBrainWorkspaceSnapshot> {
    const roots = this.workspace.workspaceFolders ?? [];
    if (!roots.length) {
      throw new Error('NavBrain needs an open workspace to reconcile.');
    }
    const scopeVersion = navBrainFingerprint(JSON.stringify({
      // Bump when eligibility, canonical selection or chunking policy changes.
      policy: 'navbrain-sources-v1',
      roots: roots.map((root) => ({ uri: root.uri.toString(), name: root.name }))
        .sort((a, b) => compareNavBrainKeys(a.uri, b.uri)),
      exclude: NAV_BRAIN_EXCLUDE_PATTERN,
      maxFiles: NAV_BRAIN_MAX_FILES,
      maxFileBytes: NAV_BRAIN_MAX_FILE_BYTES,
    }));
    const uris = selectNavBrainSources(await this.workspace.findFiles(
      '**/*', NAV_BRAIN_EXCLUDE_PATTERN,
    ));
    const sources: NavBrainSourceSnapshot[] = [];
    for (const uri of uris) {
      const stat = await this.workspace.fs.stat(uri);
      if (stat.size > NAV_BRAIN_MAX_FILE_BYTES) {
        continue;
      }
      const bytes = await this.workspace.fs.readFile(uri);
      // A source may grow between stat and read.
      if (bytes.byteLength > NAV_BRAIN_MAX_FILE_BYTES) {
        continue;
      }
      const content = Buffer.from(bytes).toString('utf8');
      if (content.includes('\u0000')) {
        continue;
      }
      sources.push({
        uri: uri.toString(),
        relativePath: this.workspace.asRelativePath(uri, false),
        sourceVersion: createHash('sha256').update(bytes).digest('hex'),
        content,
      });
    }
    return { workspaceName: roots.map((root) => root.name).join(', '), scopeVersion, sources };
  }
}
