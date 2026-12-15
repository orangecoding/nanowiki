/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import rootPkg from '../../package.json';
import { FileTree } from './components/FileTree/FileTree.jsx';
import { Editor } from './components/Editor/Editor.jsx';
import { extractHeadings, scrollToHeading } from './components/MetaRail.jsx';
import { Toast } from './components/Toast.jsx';
import { Dialog } from './components/Dialog.jsx';
import { Icon, BrandMark } from './components/Icon.jsx';
import { CommandPalette } from './components/CommandPalette.jsx';
import { EmptyState } from './components/EmptyState.jsx';
import { AppearanceSettings } from './components/AppearanceSettings.jsx';
import { SettingsPage } from './components/SettingsPage.jsx';
import { SavePill } from './components/SavePill.jsx';
import { useFileTree } from './hooks/useFileTree.js';
import { useOpenFolders } from './hooks/useOpenFolders.js';
import { useDialog } from './hooks/useDialog.js';
import { useEditor } from './hooks/useEditor.js';
import { useWebSocket } from './hooks/useWebSocket.js';
import { uploadImage, deleteImage, getContent, saveContent } from './api.js';
import { flattenTree, resolveRelative } from './utils/fileLinks.js';

const DEFAULT_SETTINGS = { accent: 'coral', width: 'focus', density: 'cozy' };

// Accent shades are dark enough to pass 4.5:1 as text on white.
const ACCENTS = {
  coral: { a: '#c13827', dim: '#a32d1f', glow: 'rgba(193,56,39,0.14)' },
  blue: { a: '#1f6fc5', dim: '#1a5ea8', glow: 'rgba(31,111,197,0.14)' },
  green: { a: '#0f7a55', dim: '#0b6446', glow: 'rgba(15,122,85,0.14)' },
  amber: { a: '#b45309', dim: '#92400e', glow: 'rgba(180,83,9,0.14)' },
  violet: { a: '#6d3fd1', dim: '#5b33b3', glow: 'rgba(109,63,209,0.14)' },
};

function Brand({ small }) {
  return (
    <div className="brand">
      <BrandMark size={small ? 24 : 22} radius={6} className="brand__mark" />
      <span className="brand__name">
        <span className="n">Nano</span>
        <span className="w">Wiki</span>
      </span>
      {!small && <span className="brand__ver">v{rootPkg.version}</span>}
    </div>
  );
}

export default function App() {
  const [activePath, setActivePath] = useState(null);
  // The main area shows the open page (or the empty state) or the Settings page
  const [view, setView] = useState('page');
  const canvasRef = useRef(null);
  const [toast, setToast] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const v = parseInt(localStorage.getItem('nw-sbw') || '248', 10);
    return isNaN(v) ? 248 : Math.max(220, Math.min(460, v));
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recentPaths, setRecentPaths] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('nw-recents') || '[]');
    } catch {
      return [];
    }
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [settings, setSettings] = useState(() => {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('nw-settings') || '{}') };
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const showToast = useCallback((msg) => setToast({ message: msg }), []);
  const { dialog, showConfirm, showPrompt, handleConfirm, handleCancel, handleSubmit } = useDialog();
  const [openFolders, toggleFolder, openFolder] = useOpenFolders();

  const { tree, refresh, create, rename, remove, move } = useFileTree({
    onError: showToast,
    showConfirm,
    showPrompt,
    onCreated: openFolder,
  });

  const handleImageDelete = useCallback(async (urlPath) => {
    try {
      await deleteImage(urlPath);
    } catch {
      /* silent */
    }
  }, []);

  const { content, dirty, savedState, setContent } = useEditor(activePath, {
    onError: showToast,
    onImageDelete: handleImageDelete,
  });

  // Apply settings to CSS custom properties
  useEffect(() => {
    localStorage.setItem('nw-settings', JSON.stringify(settings));
    const root = document.documentElement;
    const ac = ACCENTS[settings.accent] || ACCENTS.coral;
    root.style.setProperty('--accent', ac.a);
    root.style.setProperty('--accent-dim', ac.dim);
    root.style.setProperty('--accent-glow', ac.glow);
    const widthMap = { focus: '760px', wide: '940px', full: '1180px' };
    root.style.setProperty('--reading-w', widthMap[settings.width] || '760px');
  }, [settings]);

  // Persist sidebar width
  useEffect(() => {
    localStorage.setItem('nw-sbw', String(sidebarWidth));
  }, [sidebarWidth]);

  const openFile = useCallback(
    (path) => {
      setRecentPaths((prev) => {
        const next = [path, ...prev.filter((p) => p !== path)].slice(0, 20);
        localStorage.setItem('nw-recents', JSON.stringify(next));
        return next;
      });
      const segments = path.split('/');
      for (let i = 1; i < segments.length; i++) openFolder(segments.slice(0, i).join('/'));
      setActivePath(path);
      setView('page');
      setPaletteOpen(false);
      setDrawerOpen(false);
      setSheet(null);
    },
    [openFolder],
  );

  const handleCreate = useCallback(
    async (type, parentPath) => {
      const createdPath = await create(type, parentPath);
      if (type === 'file' && createdPath) openFile(createdPath);
    },
    [create, openFile],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && (k === 'k' || k === 'f')) {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (e.ctrlKey && !e.metaKey && k === 'n') {
        e.preventDefault();
        const parentPath = activePath ? activePath.split('/').slice(0, -1).join('/') || null : null;
        handleCreate('file', parentPath);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
        setSettingsOpen(false);
        setDrawerOpen(false);
        setSheet(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePath, handleCreate]);

  // WebSocket events
  const handleWsEvent = useCallback(
    (event) => {
      if (event.type === 'file:added' || event.type === 'file:deleted') refresh();
      if (event.type === 'file:deleted' && event.path === activePath) setActivePath(null);
      if (event.type === 'file:changed' && event.path === activePath) {
        setToast({
          message: 'This file was changed externally. Reload?',
          onConfirm: () => {
            setActivePath(null);
            setTimeout(() => setActivePath(event.path), 0);
            setToast(null);
          },
        });
      }
    },
    [activePath, refresh],
  );
  useWebSocket(handleWsEvent);

  // Sidebar drag resize
  const startResize = useCallback((e) => {
    e.preventDefault();
    const onMove = (ev) => {
      const x = ev.clientX;
      setSidebarWidth(Math.max(220, Math.min(460, x)));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = '';
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.body.style.userSelect = 'none';
  }, []);

  const handleNavigate = useCallback(
    (href) => {
      const paths = flattenTree(tree);
      if (activePath) {
        const relative = resolveRelative(href, activePath);
        if (paths.includes(relative)) {
          openFile(relative);
          return;
        }
      }
      if (paths.includes(href)) {
        openFile(href);
        return;
      }
      window.open(href, '_blank', 'noopener,noreferrer');
    },
    [activePath, tree, openFile],
  );

  const handleImageDrop = useCallback(
    async (file) => {
      if (!activePath) return;
      try {
        return await uploadImage(activePath, file);
      } catch (err) {
        setToast({ message: `Image upload failed: ${err.message}` });
      }
    },
    [activePath],
  );

  // An upload that finished after the user opened another note: add the image to the note it was dropped on
  const handleImageDetached = useCallback(async (notePath, { src, alt }) => {
    try {
      const markdown = await getContent(notePath);
      const image = `![${alt.replace(/[[\]\\]/g, '\\$&')}](${src})`;
      await saveContent(notePath, `${markdown.trimEnd()}\n\n${image}\n`);
      setToast({ message: `Image added to the end of ${notePath}` });
    } catch (err) {
      setToast({ message: `Could not add the image to ${notePath}: ${err.message}` });
    }
  }, []);

  // A file dropped where nothing handles it would make the browser open it and leave the app
  useEffect(() => {
    const isFileDrag = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const onDragOver = (e) => {
      if (!isFileDrag(e) || e.defaultPrevented) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
    };
    const onDrop = (e) => {
      if (isFileDrag(e)) e.preventDefault();
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const openSettings = useCallback(() => {
    setView('settings');
    setDrawerOpen(false);
    setSettingsOpen(false);
  }, []);

  const handleAction = useCallback(
    (id) => {
      setPaletteOpen(false);
      setSheet(null);
      if (id === 'new-file') handleCreate('file', null);
      else if (id === 'new-folder') handleCreate('folder', null);
      else if (id === 'settings') {
        // The appearance popover is anchored in the sidebar footer.
        setSidebarCollapsed(false);
        setSettingsOpen(true);
      } else if (id === 'open-settings') openSettings();
    },
    [handleCreate, openSettings],
  );

  const flatFiles = flattenTree(tree);

  const renderSidebar = (inDrawer) => (
    <>
      <div className="sb-brand">
        <Brand />
        {inDrawer ? (
          <button className="iconbtn" aria-label="Close sidebar" title="Close" onClick={() => setDrawerOpen(false)}>
            <Icon name="x" size={16} />
          </button>
        ) : (
          <button
            className="iconbtn"
            aria-label="Hide sidebar"
            title="Hide sidebar"
            onClick={() => setSidebarCollapsed(true)}
          >
            <Icon name="panelLeft" size={16} />
          </button>
        )}
      </div>

      <nav className="sb-nav" aria-label="Workspace">
        <button className="sb-item" onClick={() => setPaletteOpen(true)}>
          <Icon name="search" size={16} />
          <span className="sb-item__label">Search</span>
          <span className="sb-item__kbd">⌘K</span>
        </button>
        <button className="sb-item" onClick={() => handleCreate('file', null)}>
          <Icon name="plus" size={16} />
          <span className="sb-item__label">New page</span>
        </button>
      </nav>

      <div className="sb-section">
        <span className="sb-section__label">Pages</span>
        <div className="sb-section__actions">
          <button
            className="iconbtn iconbtn--sm"
            aria-label="New page"
            title="New page"
            onClick={() => handleCreate('file', null)}
          >
            <Icon name="newFile" size={14} />
          </button>
          <button
            className="iconbtn iconbtn--sm"
            aria-label="New folder"
            title="New folder"
            onClick={() => handleCreate('folder', null)}
          >
            <Icon name="newFolder" size={14} />
          </button>
        </div>
      </div>

      <div className="sidebar__tree">
        <FileTree
          tree={tree}
          activePath={activePath}
          onOpen={openFile}
          onCreate={handleCreate}
          onRename={rename}
          onDelete={remove}
          onMove={move}
          openFolders={openFolders}
          toggleFolder={toggleFolder}
        />
      </div>

      <div className="sb-foot">
        <button
          className={`sb-item${view === 'settings' ? ' sb-item--on' : ''}`}
          aria-current={view === 'settings' ? 'page' : undefined}
          onClick={openSettings}
        >
          <Icon name="settings" size={16} />
          <span className="sb-item__label">Settings</span>
        </button>
        {!inDrawer && (
          <div className="sb-foot__anchor">
            <button
              className={`sb-item${settingsOpen ? ' sb-item--on' : ''}`}
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <Icon name="settings" size={16} />
              <span className="sb-item__label">Appearance</span>
            </button>
            {settingsOpen && (
              <>
                <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={() => setSettingsOpen(false)} />
                <div className="pop settings settings-pop">
                  <AppearanceSettings settings={settings} setSettings={setSettings} />
                </div>
              </>
            )}
          </div>
        )}
        <div className="sb-foot__meta">
          <span>{flatFiles.length} pages</span>
          <span className="mono">~/wiki</span>
        </div>
      </div>
    </>
  );

  const showSidebarButton = sidebarCollapsed ? () => setSidebarCollapsed(false) : null;

  return (
    <div className={`app${settings.density === 'compact' ? ' compact' : ''}`}>
      {/* Mobile top bar */}
      <header className="mtopbar">
        <button className="iconbtn hamburger" aria-label="Open sidebar" onClick={() => setDrawerOpen(true)}>
          <Icon name="menu" size={18} />
        </button>
        <Brand small />
        <div className="mtopbar__spacer" />
        {activePath && <SavePill dirty={dirty} savedState={savedState} />}
      </header>

      {/* Body */}
      <div className="body">
        {!sidebarCollapsed && (
          <aside className="sidebar" style={{ flexBasis: sidebarWidth, width: sidebarWidth, minWidth: sidebarWidth }}>
            {renderSidebar(false)}
          </aside>
        )}
        {!sidebarCollapsed && (
          <div
            className="sb-handle"
            onMouseDown={startResize}
            onDoubleClick={() => setSidebarWidth(248)}
            title="Drag to resize · double-click to reset"
          />
        )}

        <main className="main">
          {view === 'settings' ? (
            <>
              {showSidebarButton && (
                <div className="pagebar">
                  <button
                    className="iconbtn"
                    aria-label="Show sidebar"
                    title="Show sidebar"
                    onClick={showSidebarButton}
                  >
                    <Icon name="panelLeft" size={16} />
                  </button>
                </div>
              )}
              <SettingsPage showConfirm={showConfirm} showPrompt={showPrompt} onError={showToast} />
            </>
          ) : !activePath ? (
            <>
              {showSidebarButton && (
                <div className="pagebar">
                  <button
                    className="iconbtn"
                    aria-label="Show sidebar"
                    title="Show sidebar"
                    onClick={showSidebarButton}
                  >
                    <Icon name="panelLeft" size={16} />
                  </button>
                </div>
              )}
              <EmptyState
                onOpenFile={openFile}
                onOpenPalette={() => setPaletteOpen(true)}
                onCreate={handleCreate}
                recentPaths={recentPaths}
              />
            </>
          ) : (
            <Editor
              filePath={activePath}
              content={content}
              onChange={setContent}
              onImageDrop={handleImageDrop}
              onImageDetached={handleImageDetached}
              savedState={savedState}
              dirty={dirty}
              onNavigate={handleNavigate}
              canvasRef={canvasRef}
              onShowSidebar={showSidebarButton}
            />
          )}
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="bottomnav">
        <button className={`navitem${drawerOpen ? ' active' : ''}`} onClick={() => setDrawerOpen(true)}>
          <span className="navitem__icon">
            <Icon name="panelLeft" size={20} />
          </span>
          Pages
        </button>
        <button className="navitem" onClick={() => setPaletteOpen(true)}>
          <span className="navitem__icon">
            <Icon name="search" size={20} />
          </span>
          Search
        </button>
        <button
          className={`navitem${sheet === 'outline' ? ' active' : ''}`}
          onClick={() => activePath && setSheet('outline')}
        >
          <span className="navitem__icon">
            <Icon name="outline" size={20} />
          </span>
          Outline
        </button>
        <button className={`navitem${sheet === 'settings' ? ' active' : ''}`} onClick={() => setSheet('settings')}>
          <span className="navitem__icon">
            <Icon name="settings" size={20} />
          </span>
          Appearance
        </button>
      </nav>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="drawer">
          <div className="drawer__scrim" onClick={() => setDrawerOpen(false)} />
          <div className="drawer__panel">{renderSidebar(true)}</div>
        </div>
      )}

      {/* Mobile sheets */}
      {sheet === 'outline' && activePath && (
        <div className="sheet">
          <div className="sheet__scrim" onClick={() => setSheet(null)} />
          <div className="sheet__panel">
            <div className="sheet__grip" />
            <div className="sheet__head">
              <span className="sheet__title">On this page</span>
              <button className="iconbtn" aria-label="Close" onClick={() => setSheet(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="sheet__body">
              <nav className="outline">
                {extractHeadings(content).length === 0 ? (
                  <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>No headings</span>
                ) : (
                  extractHeadings(content).map((h) => (
                    <a
                      key={h.id}
                      href={`#${h.id}`}
                      className={h.level === 3 ? 'lvl3' : ''}
                      onClick={(e) => {
                        e.preventDefault();
                        setSheet(null);
                        scrollToHeading(canvasRef.current, h.id);
                      }}
                    >
                      {h.text}
                    </a>
                  ))
                )}
              </nav>
            </div>
          </div>
        </div>
      )}
      {sheet === 'settings' && (
        <div className="sheet">
          <div className="sheet__scrim" onClick={() => setSheet(null)} />
          <div className="sheet__panel">
            <div className="sheet__grip" />
            <div className="sheet__head">
              <span className="sheet__title">Appearance</span>
              <button className="iconbtn" aria-label="Close" onClick={() => setSheet(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="sheet__body">
              <AppearanceSettings settings={settings} setSettings={setSettings} />
            </div>
          </div>
        </div>
      )}

      {/* Command palette */}
      {paletteOpen && (
        <CommandPalette
          tree={tree}
          activePath={activePath}
          onClose={() => setPaletteOpen(false)}
          onOpenFile={openFile}
          onAction={handleAction}
          recentPaths={recentPaths}
        />
      )}

      {/* Toasts and dialogs */}
      {toast && <Toast message={toast.message} onConfirm={toast.onConfirm} onDismiss={() => setToast(null)} />}
      {dialog && (
        <Dialog
          type={dialog.type}
          message={dialog.message}
          defaultValue={dialog.defaultValue}
          confirmLabel={dialog.confirmLabel}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
