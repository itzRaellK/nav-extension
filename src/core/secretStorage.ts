import * as vscode from "vscode";

export class SecretStorage {
  constructor(private readonly storage: vscode.SecretStorage) {}

  async save(key: string, value: string): Promise<void> {
    await this.storage.store(key, value);
  }

  async get(key: string): Promise<string | undefined> {
    return this.storage.get(key);
  }

  async delete(key: string): Promise<void> {
    await this.storage.delete(key);
  }

  async delet(key: string): Promise<void> {
    await this.storage.delete(key);
  }
}
