import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/vdr-editorial.css'
import './styles/vdr-motion.css'
import './styles/vdr-theme.css'
import App from './App.tsx'

// ----------------------------------------------------
// 1. Filter out upstream Three.js Clock deprecation warning
// Used internally by @react-three/fiber v9 until upstream R3F migrates to THREE.Timer
// ----------------------------------------------------
if (typeof window !== 'undefined') {
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    if (
      typeof args[0] === 'string' &&
      (args[0].includes('THREE.Clock: This module has been deprecated') ||
       args[0].includes('Clock: This module has been deprecated'))
    ) {
      return;
    }
    originalWarn.apply(console, args);
  };

  // ----------------------------------------------------
  // 2. Defensive DOM Node Removal & Insertion Guards
  // Prevents React 19 reconciler collisions when external canvas roots unmount or transition
  // ----------------------------------------------------
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if (child && child.parentNode !== this) {
      if (child.parentNode) {
        return child.parentNode.removeChild(child) as T;
      }
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(newNode: T, referenceNode: Node | null): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return this.appendChild(newNode) as T;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

createRoot(document.getElementById('root')!).render(
  <App />
);
