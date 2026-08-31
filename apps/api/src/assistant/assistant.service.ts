import { Injectable, Logger } from "@nestjs/common";
import { type AssistantRequest, type AssistantResponse } from "./assistant.controller.js";

/**
 * Platform-aware AI assistant using local Ollama LLM.
 * Lightweight model (Phi-2, TinyLlama) for VPS compatibility.
 * Context-aware to guide users through MOWAKIL platform features.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);
  private groqApiKey = process.env.GROQ_API_KEY || "";
  private conversationHistory = new Map<string, { role: string; content: string }[]>();

  /** System prompt that makes the LLM understand MOWAKIL platform */
  private getSystemPrompt(context?: AssistantRequest["context"]): string {
    const currentFeature = context?.currentFeature || "general";
    const featureContext = this.getFeatureGuidance(currentFeature);

    return `You are a helpful legal practice management assistant for MOWAKIL, a platform designed for law firms.
You provide guidance on how to use MOWAKIL features, workflow best practices, and legal case management.

Current context: ${currentFeature}
${featureContext}

Platform features:
- Dossiers: Case file management system
- Clients: Client relationship management
- Parties: Case participant tracking
- Deadlines: Important dates and reminders
- Hearings: Court session scheduling
- Documents: File storage and management
- Team: Collaboration and permissions
- Finances: Invoice and payment tracking

Guidelines:
1. Provide clear, actionable guidance in the user's language (Arabic or English)
2. Reference specific platform features when relevant
3. Use simple language suitable for legal professionals
4. If the user asks about the platform, guide them through features
5. Keep responses concise and focused
6. If you don't know something, admit it honestly`;
  }

  private getFeatureGuidance(feature: string): string {
    const guidance: Record<string, string> = {
      dossiers: `Dossiers (cases) are the core of MOWAKIL. Help users:
- Create new dossier files
- Organize case information
- Track case status and important dates
- Link clients and parties to cases
- Manage documents within each case`,

      clients: `Clients section manages law firm relationships. Guide users on:
- Adding and managing client contacts
- Linking clients to multiple cases
- Updating client information
- Organizing client documents`,

      parties: `Parties are case participants (plaintiff, defendant, etc.). Help with:
- Adding parties to cases
- Tracking party roles
- Managing party contact info
- Linking parties across cases`,

      deadlines: `Deadlines module tracks important dates. Assist with:
- Creating case deadlines
- Setting appeal deadlines
- Configuring reminders
- Organizing deadlines by case`,

      hearings: `Hearings tracks court sessions. Guide users on:
- Scheduling court dates
- Recording hearing outcomes
- Linking hearings to cases
- Setting notifications`,

      documents: `Documents management stores case files. Help with:
- Uploading and organizing documents
- Categorizing files
- Searching document library
- Exporting case documents`,

      team: `Team management handles collaboration. Assist with:
- Adding team members
- Setting user permissions
- Managing access levels
- Organizing team roles`,

      finances: `Finance module tracks billing. Guide on:
- Creating invoices
- Recording payments
- Tracking case expenses
- Generating financial reports`,
    };

    return guidance[feature] || "";
  }

  async chat(request: AssistantRequest): Promise<AssistantResponse> {
    const { message, context } = request;
    const conversationId = context?.conversationId || this.generateId();

    try {
      // Build conversation history
      const history = this.conversationHistory.get(conversationId) || [];
      const systemPrompt = this.getSystemPrompt(context);

      // Prepare messages for Ollama
      const messages = [
        { role: "system", content: systemPrompt },
        ...history.map((h) => ({ role: h.role as "user" | "assistant", content: h.content })),
        { role: "user", content: message },
      ];

      // Call Groq
      const reply = await this.callGroq(messages);

      // Store in history
      history.push({ role: "user", content: message });
      history.push({ role: "assistant", content: reply });
      this.conversationHistory.set(conversationId, history);

      return {
        reply,
        conversationId,
        context: {
          feature: context?.currentFeature,
          page: context?.currentPage,
        },
      };
    } catch (error) {
      this.logger.error(`Assistant error: ${error}`);
      return {
        reply:
          "I encountered an error processing your request. Please try again or contact support.",
        conversationId,
      };
    }
  }

  private async callGroq(
    messages: { role: string; content: string }[],
  ): Promise<string> {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.groqApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama-3.1-8b-instant",
          messages: messages.map((m) => ({
            role: m.role === "system" ? "system" : m.role === "user" ? "user" : "assistant",
            content: m.content,
          })),
          max_tokens: 256,
          temperature: 0.7,
        }),
      });

      if (!response.ok) {
        throw new Error(`Groq API error: ${response.statusText}`);
      }

      const data = (await response.json()) as {
        choices: [{ message: { content: string } }];
      };
      return data.choices[0].message.content.trim();
    } catch (error) {
      this.logger.error(`Groq connection error: ${error}`);
      return "I'm currently unavailable. Please check your Groq API key.";
    }
  }

  private generateId(): string {
    return `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
