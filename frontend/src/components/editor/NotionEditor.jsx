import { useEffect, useRef } from "react";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { MantineProvider } from "@mantine/core";
import "@mantine/core/styles.css";
import "@blocknote/mantine/style.css";
import './NotionEditor.css';

export default function NotionEditor({
    initialContent,
    onChange,
    editable = true,
    onEditorReady
}) {
    // Initialize editor
    const editor = useCreateBlockNote({
        // If initialContent is an array, use it as blocks. Otherwise start undefined (empty)
        initialContent: Array.isArray(initialContent) ? initialContent : undefined,
    });

    // Expose editor instance
    useEffect(() => {
        if (editor && onEditorReady) {
            onEditorReady(editor);
        }
    }, [editor, onEditorReady]);

    // Handle Legacy HTML Content — run once per mount so parent re-renders never wipe edits
    const hydratedInitialRef = useRef(false);
    useEffect(() => {
        if (hydratedInitialRef.current || !editor || Array.isArray(initialContent)) return;
        hydratedInitialRef.current = true;
        if (typeof initialContent === 'string' && initialContent.trim().length > 0) {
            let cancelled = false;
            (async () => {
                const blocks = await editor.tryParseHTMLToBlocks(initialContent);
                if (!cancelled) {
                    editor.replaceBlocks(editor.document, blocks);
                }
            })();
            return () => { cancelled = true; };
        }
    }, [editor, initialContent]);

    if (!editor) {
        return <div className="p-4 text-zinc-500">Loading Editor...</div>;
    }

    return (
        <MantineProvider>
            <div className="notion-editor-wrapper">
                <BlockNoteView
                    editor={editor}
                    editable={editable}
                    onChange={() => {
                        // Pass the document JSON back to parent
                        if (onChange) onChange(editor.document);
                    }}
                    theme="dark"
                />
            </div>
        </MantineProvider>
    );
}
