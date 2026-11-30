package ai_codebase_assistence.server.services.ai;

import com.openai.errors.OpenAIException;
import com.openai.errors.OpenAIServiceException;

/** Safe deployment-facing messages, never raw provider error bodies. */
public final class OpenRouterErrors {
    private OpenRouterErrors() { }

    public static boolean isOpenRouterFailure(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof OpenAIException || cause instanceof OpenRouterHttpInterceptor.StreamFailure) return true;
        }
        return false;
    }

    public static int status(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof OpenRouterHttpInterceptor.StreamFailure stream) return stream.status();
            if (cause instanceof OpenAIServiceException service) return service.statusCode();
            if (cause instanceof java.net.SocketTimeoutException
                    || cause instanceof java.net.http.HttpTimeoutException
                    || cause instanceof java.util.concurrent.TimeoutException) return 504;
        }
        return 502;
    }

    public static String message(Throwable error) {
        return switch (status(error)) {
            case 400, 404, 422 -> "OpenRouter rejected the request. Check the model ID, input size, and model capabilities.";
            case 401, 403 -> "OpenRouter authentication or permissions failed. Check OPENROUTER_API_KEY and account permissions.";
            case 402 -> "OpenRouter credits are unavailable. Check the account balance and API key spending limit.";
            case 408, 504 -> "OpenRouter timed out. Please try again.";
            case 429 -> "OpenRouter request limit reached. Wait before trying again.";
            default -> "OpenRouter is unavailable or returned an invalid response. Please try again later.";
        };
    }
}
