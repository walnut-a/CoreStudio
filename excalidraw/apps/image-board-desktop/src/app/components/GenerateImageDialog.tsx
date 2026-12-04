import "./GenerateImageDialog.css";

import { copy } from "../copy";

import { GenerateDialogAdvancedSettings } from "./GenerateDialogAdvancedSettings";
import { GenerateDialogBody } from "./GenerateDialogBody";
import { GenerateDialogComposerSection } from "./GenerateDialogComposerSection";
import {
  useGenerateImageDialogRuntime,
  type UseGenerateImageDialogRuntimeInput,
} from "./GenerateImageDialogRuntime";

export interface GenerateImageDialogProps
  extends UseGenerateImageDialogRuntimeInput {
  loading: boolean;
}

export const GenerateImageDialog = (props: GenerateImageDialogProps) => {
  const { open, loading } = props;
  const {
    panelRef,
    handleSubmit,
    composerSectionProps,
    bodyProps,
    advancedSettingsProps,
  } = useGenerateImageDialogRuntime(props);

  if (!open) {
    return null;
  }

  return (
    <section
      className="generate-panel"
      ref={panelRef}
      aria-label={copy.generateDialog.title}
    >
      <h3>{copy.workbench.imageGeneration}</h3>
      <form className="generate-panel__form" onSubmit={handleSubmit}>
        <GenerateDialogComposerSection {...composerSectionProps} />
      </form>

      <GenerateDialogBody
        {...bodyProps}
        advancedContent={
          <GenerateDialogAdvancedSettings {...advancedSettingsProps} />
        }
      />
      {loading && <p role="status">{copy.generateDialog.generating}</p>}
    </section>
  );
};
