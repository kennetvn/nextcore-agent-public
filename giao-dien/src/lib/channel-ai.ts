export type ChannelAiMode = 'CHUNG' | 'TAT' | 'NGOAI_GIO' | 'LUON';

/** Bật ở từng kênh là LUON. CHUNG theo cài đặt workspace, mà workspace mới đang TAT nên gửi CHUNG thì Agent vẫn im. */
export const nextChannelAiMode = (isOn: boolean): ChannelAiMode => (isOn ? 'TAT' : 'LUON');

/** Chế độ thật của kênh. API trả null khi kênh theo workspace; thiếu cài đặt workspace thì coi là tắt. */
export function effectiveAiMode(channelMode: string | null | undefined, workspaceMode?: string | null): Exclude<ChannelAiMode, 'CHUNG'> {
  const mode = channelMode && channelMode !== 'CHUNG' ? channelMode : workspaceMode;
  return mode === 'LUON' || mode === 'NGOAI_GIO' ? mode : 'TAT';
}
