package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/prism-trade/backend/internal/models"
)

type LLMClient struct {
	httpClient *http.Client
}

func NewLLMClient() *LLMClient {
	return &LLMClient{
		httpClient: &http.Client{Timeout: 60 * time.Second},
	}
}

func (c *LLMClient) ChatJSON(ctx context.Context, provider *models.AIProvider, apiKey, systemPrompt, userPrompt string) (string, error) {
	if provider == nil || provider.ProviderType == "ensemble" || strings.TrimSpace(apiKey) == "" {
		return "", errors.New("using built-in quant ensemble")
	}

	switch provider.ProviderType {
	case "anthropic":
		return c.callAnthropic(ctx, provider, apiKey, systemPrompt, userPrompt)
	case "gemini":
		return c.callGemini(ctx, provider, apiKey, systemPrompt, userPrompt)
	default:
		return c.callOpenAICompatible(ctx, provider, apiKey, systemPrompt, userPrompt)
	}
}

func (c *LLMClient) callOpenAICompatible(ctx context.Context, provider *models.AIProvider, apiKey, systemPrompt, userPrompt string) (string, error) {
	baseURL := strings.TrimRight(provider.BaseURL, "/")
	if baseURL == "" {
		if provider.ProviderType == "deepseek" {
			baseURL = "https://api.deepseek.com/v1"
		} else {
			baseURL = "https://api.openai.com/v1"
		}
	}
	payload := map[string]any{
		"model":       provider.ModelName,
		"temperature": provider.Temperature,
		"max_tokens":  provider.MaxTokens,
		"messages": []map[string]string{
			{"role": "system", "content": systemPrompt},
			{"role": "user", "content": userPrompt},
		},
	}
	bodyBytes, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/chat/completions", bytes.NewReader(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+apiKey)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 65536))
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("llm HTTP %d: %s", resp.StatusCode, string(raw))
	}
	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Choices) == 0 {
		return "", errors.New("invalid openai-compatible response")
	}
	return extractJSONObject(parsed.Choices[0].Message.Content), nil
}

func (c *LLMClient) callAnthropic(ctx context.Context, provider *models.AIProvider, apiKey, systemPrompt, userPrompt string) (string, error) {
	baseURL := strings.TrimRight(provider.BaseURL, "/")
	if baseURL == "" {
		baseURL = "https://api.anthropic.com"
	}
	payload := map[string]any{
		"model":       provider.ModelName,
		"max_tokens":  provider.MaxTokens,
		"temperature": provider.Temperature,
		"system":      systemPrompt,
		"messages": []map[string]string{
			{"role": "user", "content": userPrompt},
		},
	}
	bodyBytes, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/v1/messages", bytes.NewReader(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", apiKey)
	req.Header.Set("anthropic-version", "2023-06-01")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 65536))
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("anthropic HTTP %d: %s", resp.StatusCode, string(raw))
	}
	var parsed struct {
		Content []struct {
			Text string `json:"text"`
		} `json:"content"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Content) == 0 {
		return "", errors.New("invalid anthropic response")
	}
	return extractJSONObject(parsed.Content[0].Text), nil
}

func (c *LLMClient) callGemini(ctx context.Context, provider *models.AIProvider, apiKey, systemPrompt, userPrompt string) (string, error) {
	baseURL := strings.TrimRight(provider.BaseURL, "/")
	if baseURL == "" || strings.Contains(baseURL, "openai.com") || strings.Contains(baseURL, "deepseek.com") || strings.Contains(baseURL, "anthropic.com") {
		baseURL = "https://generativelanguage.googleapis.com/v1beta"
	}
	modelName := strings.TrimPrefix(provider.ModelName, "models/")
	endpoint := fmt.Sprintf("%s/models/%s:generateContent?key=%s", baseURL, modelName, apiKey)
	payload := map[string]any{
		"systemInstruction": map[string]any{
			"parts": []map[string]string{
				{"text": systemPrompt},
			},
		},
		"contents": []map[string]any{
			{
				"parts": []map[string]string{
					{"text": userPrompt},
				},
			},
		},
		"generationConfig": map[string]any{
			"temperature":      provider.Temperature,
			"responseMimeType": "application/json",
		},
	}
	bodyBytes, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 262144))
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("gemini HTTP %d: %s", resp.StatusCode, string(raw))
	}
	var parsed struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text    string `json:"text"`
					Thought bool   `json:"thought"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Candidates) == 0 || len(parsed.Candidates[0].Content.Parts) == 0 {
		return "", errors.New("invalid gemini response")
	}
	parts := parsed.Candidates[0].Content.Parts
	var finalOut string
	for _, pt := range parts {
		if !pt.Thought && strings.TrimSpace(pt.Text) != "" {
			finalOut = pt.Text
		}
	}
	if finalOut == "" {
		finalOut = parts[len(parts)-1].Text
	}
	return extractJSONObject(finalOut), nil
}

func (c *LLMClient) TestConnectivity(ctx context.Context, provider *models.AIProvider, apiKey string) (bool, string) {
	if provider.ProviderType == "ensemble" {
		return true, "Prism 内置多因子+记忆增强量化推理引擎运行正常 (零外部延迟)"
	}
	if strings.TrimSpace(apiKey) == "" {
		return false, "尚未配置外部模型 API Key，系统将自动降级使用内置 Quant-AI Ensemble 引擎"
	}
	out, err := c.ChatJSON(ctx, provider, apiKey, "Respond strictly with JSON.", `{"ping":"ok"} -> return {"status":"ok"}`)
	if err != nil {
		return false, "外部 LLM 调用失败: " + err.Error()
	}
	return true, fmt.Sprintf("LLM 模型 (%s) 连通性测试通过: %s", provider.ModelName, out)
}

func extractJSONObject(text string) string {
	trimmed := strings.TrimSpace(text)
	start := strings.Index(trimmed, "{")
	end := strings.LastIndex(trimmed, "}")
	if start >= 0 && end > start {
		return trimmed[start : end+1]
	}
	return trimmed
}
