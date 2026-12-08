/** 사용자에게 전달하는 JSON 응답. responseTime은 응답 생성 시각의 epoch 밀리초다. */
export type ApiResponse<T> = {
  responseTime: string;
} & (
  | { success: true; data: T; message: null; errorCode: null }
  | { success: false; data: T | null; message: string; errorCode: string }
);

export const ApiResponse = {
  success<T>(data: T): ApiResponse<T> {
    return { success: true, data, message: null, errorCode: null, responseTime: String(Date.now()) };
  },

  failure<T>(errorCode: string, message: string, data: T | null = null): ApiResponse<T> {
    return { success: false, data, message, errorCode, responseTime: String(Date.now()) };
  },
};
