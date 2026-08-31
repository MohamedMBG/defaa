import { Body, Controller, Post } from "@nestjs/common";
import { AssistantService } from "./assistant.service.js";

export type AssistantRequest = {
  message: string;
  context?: {
    currentPage?: string;
    currentFeature?: string;
    userId?: string;
    conversationId?: string;
  };
};

export type AssistantResponse = {
  reply: string;
  conversationId: string;
  context?: Record<string, unknown>;
};

@Controller("assistant")
export class AssistantController {
  constructor(private readonly assistantService: AssistantService) {}

  @Post("chat")
  async chat(@Body() request: AssistantRequest): Promise<AssistantResponse> {
    return this.assistantService.chat(request);
  }
}
