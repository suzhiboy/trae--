import { useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, ScanSearch } from 'lucide-react';
import {
  getAiSettings,
  recordAiFailure,
  recordAiSuccess,
  recordAiVisionCheck,
} from '../../services/aiCredential';
import { requestImageRecognition, type FreeformFailure } from '../../services/freeformDiagnosis';
import type { AiCredential, AiRequestCredential, OcrResult } from '../../types';

/**
 * 只有真正发往模型并返回的错误才更新 OCR 能力记录。
 * 本地文件读取/压缩失败留在上传区，不能抹掉之前已经通过的图片验证。
 */
export function applyImageFailure(
  response: FreeformFailure,
  credential: AiCredential | AiRequestCredential,
  visionModel: string,
  onLocalError: (message: string) => void,
  onError: (failure: FreeformFailure) => void,
  onLocalFailure: () => void,
): void {
  if (response.local) {
    onLocalError(response.message);
    onLocalFailure();
    return;
  }
  recordAiFailure(credential, response.code, response.message);
  recordAiVisionCheck(credential, { ok: false, model: visionModel, message: response.message });
  onError(response);
}

export default function ImageInput({
  disabled,
  credential,
  visionModel,
  onStart,
  onRecognized,
  onError,
  onLocalFailure,
  onFileSelected,
}: {
  disabled: boolean;
  credential: AiCredential | AiRequestCredential | null;
  visionModel: string;
  onStart: () => void;
  onRecognized: (result: OcrResult) => void;
  onError: (failure: FreeformFailure) => void;
  /** 本地读取/解码失败：只退出识别状态，错误留在上传区。 */
  onLocalFailure: () => void;
  onFileSelected: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const choose = () => {
    if (!disabled) input.current?.click();
  };

  const selectFile = (next: File | null) => {
    if (preview) URL.revokeObjectURL(preview);
    if (!next) {
      setFile(null);
      setPreview(null);
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(next.type)) {
      setLocalError('请上传 JPG、PNG 或 WebP 图片。');
      return;
    }
    if (next.size > 12 * 1024 * 1024) {
      setLocalError('图片超过 12MB，请压缩或重新拍照。');
      return;
    }
    setLocalError('');
    setFile(next);
    setPreview(URL.createObjectURL(next));
    onFileSelected();
  };

  const recognize = async () => {
    if (!file || busy || disabled) return;
    if (!visionModel) {
      setLocalError('当前设置没有可用模型，无法识别图片。请先在「AI 设置」选择供应商并填写文本或图片模型。');
      return;
    }
    if (!credential) {
      setLocalError('已选择自定义 Key，但尚未启用。请先在「AI 设置」中填写并启用，或切回站点配置。');
      return;
    }
    setBusy(true);
    setLocalError('');
    onStart();
    const response = await requestImageRecognition(file, credential);
    setBusy(false);

    // 发起请求后设置已改变：结果不属于当前配置，不写入任何能力状态。
    const requestRevision = 'revision' in credential ? credential.revision : undefined;
    if (requestRevision !== undefined && requestRevision !== getAiSettings().revision) {
      setLocalError('设置已更改，本次识别结果已忽略；请用当前设置重新识别。');
      onLocalFailure();
      return;
    }

    if (response.ok) {
      recordAiSuccess(credential);
      // 只有当前配置实际识别成功，才把图片识别标记为通过。
      recordAiVisionCheck(credential, { ok: true, model: visionModel, message: '图片识别已通过' });
      onRecognized(response.result);
      return;
    }

    applyImageFailure(response, credential, visionModel, setLocalError, onError, onLocalFailure);
  };

  return (
    <div className="freeform-image">
      <div className="freeform-image__head">
        <span>拍照 / 上传</span>
        <small>识别结果先确认，再诊断</small>
      </div>

      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        capture="environment"
        className="freeform-file-input"
        aria-label="选择题目图片"
        onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
      />

      {preview ? (
        <div className="freeform-image__preview">
          <img src={preview} alt="待识别的题目或手写步骤" />
          <div>
            <span>{file?.name || '已选择图片'}</span>
            <button type="button" className="practice-text-button" onClick={choose} disabled={disabled || busy}>
              <RotateCcw aria-hidden="true" />重新选择
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="freeform-image__drop"
          onClick={choose}
          disabled={disabled || busy}
        >
          <Camera aria-hidden="true" />
          <strong>拍照或上传题目</strong>
          <span>支持 JPG / PNG / WebP；手写步骤也可一起拍进去</span>
        </button>
      )}

      {preview && (
        <button
          type="button"
          className="outline-button freeform-image__recognize"
          onClick={recognize}
          disabled={disabled || busy || !visionModel}
        >
          <ScanSearch aria-hidden="true" />
          {busy ? '正在识别…' : '识别图片'}
        </button>
      )}

      {localError && <p className="freeform-image__error" role="alert">{localError}</p>}
      <p className="freeform-image__note">
        {visionModel
          ? `图片识别会使用 ${visionModel}。若该模型不支持图片，请在「AI 设置」填写图片模型 ID；文本诊断不受影响。`
          : '当前设置没有可用模型，图片识别不可用。请先在「AI 设置」选择供应商并填写模型；文本诊断不受影响。'}
        图片仅用于本次识别，不会写入本机历史记录。
        使用自定义 Key 时，Key 只随本次请求转发，不保存在图片或识别结果里。
      </p>
    </div>
  );
}
