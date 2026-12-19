import axios from 'axios';

export interface ApiErrorInfo {
  status: number | null;
  code: string | null;
  message: string;
  isNetworkError: boolean;
  isUnauthorized: boolean;
  isUnavailable: boolean;
  isValidationError: boolean;
  isTimeout: boolean;
}

interface ValidationDetailItem {
  loc?: Array<string | number>;
  msg?: string;
}

interface ErrorResponseBody {
  detail?: string | ValidationDetailItem[];
  code?: string;
}

export function extractApiError(error: unknown): ApiErrorInfo {
  if (!axios.isAxiosError<ErrorResponseBody>(error)) {
    return {
      status: null,
      code: null,
      message: error instanceof Error ? error.message : 'An unexpected error occurred.',
      isNetworkError: false,
      isUnauthorized: false,
      isUnavailable: false,
      isValidationError: false,
      isTimeout: false,
    };
  }

  const isTimeout = error.code === 'ECONNABORTED' || error.message.toLowerCase().includes('timeout');
  const status = error.response?.status ?? null;
  const data = error.response?.data;
  const code = typeof data?.code === 'string' ? data.code : null;

  if (!error.response) {
    return {
      status: null,
      code: isTimeout ? 'timeout' : 'network_error',
      message: isTimeout
        ? 'The request timed out. Please try again.'
        : 'Unable to connect to Night Rider. Please check whether the backend is running.',
      isNetworkError: !isTimeout,
      isUnauthorized: false,
      isUnavailable: true,
      isValidationError: false,
      isTimeout,
    };
  }

  let message = '';
  if (typeof data?.detail === 'string') {
    message = data.detail;
  } else if (Array.isArray(data?.detail) && data.detail.length > 0) {
    message = data.detail
      .map((item) => {
        const loc = item.loc?.filter((part) => part !== 'body').join('.');
        const msg = item.msg ?? 'Invalid value';
        return loc ? `${loc}: ${msg}` : msg;
      })
      .join('; ');
  }

  if (!message) {
    switch (status) {
      case 401:
        message = 'Your rider session token is missing or invalid. Please register or update your token.';
        break;
      case 403:
        message = 'You do not have permission to perform this action.';
        break;
      case 404:
        message = 'The requested resource was not found.';
        break;
      case 409:
        message = 'This action conflicts with the current state.';
        break;
      case 422:
        message = 'Please check the submitted fields and try again.';
        break;
      case 429:
        message = 'Too many requests. Please wait a moment and try again.';
        break;
      case 502:
      case 503:
      case 504:
        message = 'The backend or an upstream data provider is temporarily unavailable. Please retry.';
        break;
      default:
        message = `Request failed (HTTP ${status}). Please try again.`;
    }
  }

  return {
    status,
    code,
    message,
    isNetworkError: false,
    isUnauthorized: status === 401,
    isUnavailable: status === 502 || status === 503 || status === 504,
    isValidationError: status === 422,
    isTimeout: status === 504,
  };
}

export function getErrorMessage(error: unknown): string {
  return extractApiError(error).message;
}
