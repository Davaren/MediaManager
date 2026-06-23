import { useState, type ReactNode } from 'react';
import { createGeneratedEditorPhoto } from '../editor/generatedEditorPhoto';
import { downloadGeneratedMedia } from '../lib/downloadGeneratedMedia';
import { openPhotoInEditor } from '../navigation/editorOverlayRef';
import { IconDownload, IconEdit, IconMaximize } from './viewer/ViewerIcons';

interface Props {
  url: string;
  prompt?: string;
  kind: 'image' | 'video';
  thumbnail: ReactNode;
  onPreview: () => void;
}

export default function GeneratedMediaThumbToolbar({
  url,
  prompt,
  kind,
  thumbnail,
  onPreview,
}: Props) {
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      await downloadGeneratedMedia({ url, prompt, kind });
    } finally {
      setDownloading(false);
    }
  };

  const edit = () => {
    openPhotoInEditor(createGeneratedEditorPhoto(url, prompt));
  };

  return (
    <div className="ai-generated-media-thumb">
      {thumbnail}
      <div className="ai-generated-media-thumb-toolbar" role="toolbar" aria-label="Generated media actions">
        <button
          type="button"
          className="ai-generated-media-thumb-btn"
          onClick={onPreview}
          aria-label="Preview"
          title="Preview"
        >
          <IconMaximize size={16} />
        </button>
        {kind === 'image' && (
          <button
            type="button"
            className="ai-generated-media-thumb-btn"
            onClick={edit}
            aria-label="Edit"
            title="Edit"
          >
            <IconEdit size={16} />
          </button>
        )}
        <button
          type="button"
          className="ai-generated-media-thumb-btn"
          onClick={() => void download()}
          disabled={downloading}
          aria-label="Download"
          title="Download"
        >
          <IconDownload size={16} />
        </button>
      </div>
    </div>
  );
}
