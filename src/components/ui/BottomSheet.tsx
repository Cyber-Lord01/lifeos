import React from 'react';
import { Modal, ModalProps } from './Modal';

export interface BottomSheetProps extends Omit<ModalProps, 'presentation'> {}

/**
 * Sheet-presented modal surface adhering to Obsidian Intelligence bottom-sheet styling.
 */
export function BottomSheet({ showHandle = true, ...props }: BottomSheetProps) {
  return <Modal {...props} showHandle={showHandle} presentation="sheet" />;
}
