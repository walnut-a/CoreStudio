import { expect, it, vi } from "vitest";
import { generateGeminiImages } from "./gemini";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

it("sends the selected 1K tier for a wide Gemini image", async () => {
  generateContent.mockRejectedValueOnce(new Error("stub"));
  await expect(
    generateGeminiImages({
      apiKey: "test",
      request: {
        provider: "gemini",
        model: "gemini-3-pro-image",
        prompt: "test",
        width: 1344,
        height: 756,
        aspectRatio: "16:9",
        resolution: "1K",
        imageCount: 1,
      },
    }),
  ).rejects.toThrow("stub");
  expect(generateContent.mock.calls[0][0].config.imageConfig).toEqual({
    aspectRatio: "16:9",
    imageSize: "1K",
  });
});
