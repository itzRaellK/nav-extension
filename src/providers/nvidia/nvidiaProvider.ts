import OpenAI from "openai";

import { AIProvider, AIChatRequest, AIChatResponse } from "../aiProvider";

export class NvidiaProvider implements AIProvider {
  private readonly client: OpenAI;

  constructor(
    apiKey: string,
    private readonly model: string = "z-ai/glm-5.2",
  ) {
    this.client = new OpenAI({
      apiKey,
      baseURL: "https://integrate.api.nvidia.com/v1",
    });
  }

  async chat(request: AIChatRequest): Promise<AIChatResponse> {
    const completion = await this.client.chat.completions.create({
      model: this.model,
      messages: request.messages,
      stream: false,
    });

    const content = completion.choices[0]?.message?.content;

    if (!content) {
      throw new Error("NVIDIA returned an empty response.");
    }

    return {
      content,
    };
  }
}
