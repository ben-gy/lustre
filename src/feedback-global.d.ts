// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ben Richardson — https://benrichardson.dev
// See ADDITIONAL-TERMS.md for the section 7(b) attribution requirement.
//
// The feedback widget is HOSTED (feedback.benrichardson.dev/w.js) and self-mounts. This is the whole
// integration on our side: one ambient type so `window.feedback?.open()` typechecks from the results
// screen, which is where a frustrated player actually is when they want to report something.

declare global {
  interface Window {
    feedback?: {
      open(o?: { returnFocusTo?: HTMLElement | null; build?: string; label?: string }): void;
      mount(o?: object): void;
    };
  }
}

export {};
