import React, { useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Platform,
  Linking,
  TextStyle,
} from 'react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import type { ThemeColors } from '../../constants/designTokens';
import {
  MarkdownBlock,
  MarkdownInline,
  inlineNodesToPlainText,
  parseMarkdownBlocks,
} from '../../utils/markdown';

interface MarkdownMessageTextProps {
  text: string;
}

const MONOSPACE_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

function openExternalUrl(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  if (typeof Linking?.openURL === 'function') {
    void Linking.openURL(url).catch(() => {
      // Ignore environments without URL handler
    });
  }
}

function computeTableColumnWidths(
  headers: MarkdownInline[][],
  rows: MarkdownInline[][][]
): number[] {
  const colCount = headers.length;
  const widths: number[] = [];

  for (let colIdx = 0; colIdx < colCount; colIdx++) {
    let maxLineChars = 0;
    const candidates = [headers[colIdx], ...rows.map((r) => r[colIdx] ?? [])];

    for (const cellNodes of candidates) {
      const plain = inlineNodesToPlainText(cellNodes);
      for (const line of plain.split('\n')) {
        if (line.length > maxLineChars) {
          maxLineChars = line.length;
        }
      }
    }

    const estimated = Math.ceil(maxLineChars * 7.8) + 26;
    widths.push(Math.max(96, Math.min(220, estimated)));
  }

  return widths;
}

function renderInlineNodes(
  nodes: MarkdownInline[],
  keyPrefix: string
): React.ReactNode {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'text':
        return node.text;
      case 'bold':
        return (
          <Text key={key} style={styles.boldText}>
            {renderInlineNodes(node.children, key)}
          </Text>
        );
      case 'italic':
        return (
          <Text key={key} style={styles.italicText}>
            {renderInlineNodes(node.children, key)}
          </Text>
        );
      case 'bold_italic':
        return (
          <Text key={key} style={[styles.boldText, styles.italicText]}>
            {renderInlineNodes(node.children, key)}
          </Text>
        );
      case 'code':
        return (
          <Text key={key} style={styles.inlineCode}>
            {node.text}
          </Text>
        );
      case 'link':
        return (
          <Text
            key={key}
            style={styles.linkText}
            onPress={() => openExternalUrl(node.url)}
            accessibilityRole="link"
          >
            {node.label}
          </Text>
        );
    }
  });
}

function getHeadingStyle(level: 1 | 2 | 3 | 4 | 5 | 6): TextStyle {
  switch (level) {
    case 1:
      return styles.heading1;
    case 2:
      return styles.heading2;
    case 3:
      return styles.heading3;
    case 4:
      return styles.heading4;
    case 5:
      return styles.heading5;
    case 6:
    default:
      return styles.heading6;
  }
}

export const MarkdownMessageText: React.FC<MarkdownMessageTextProps> = ({
  text,
}) => {
  const { colors } = useTheme();
  const blocks: MarkdownBlock[] = useMemo(
    () => parseMarkdownBlocks(text),
    [text]
  );
  const themedPrimary = { color: colors.textPrimary };
  const themedSecondary = { color: colors.textSecondary };

  if (blocks.length === 0) {
    return <Text style={[styles.paragraphText, themedPrimary]}>{text}</Text>;
  }

  return (
    <View style={styles.markdownStack}>
      {blocks.map((block, blockIdx) => {
        const key = `md-b-${blockIdx}`;

        switch (block.type) {
          case 'paragraph':
            return (
              <Text key={key} style={[styles.paragraphText, themedPrimary]}>
                {renderInlineNodes(block.inlines, key)}
              </Text>
            );

          case 'heading':
            return (
              <Text
                key={key}
                style={[
                  getHeadingStyle(block.level),
                  block.level >= 5 ? themedSecondary : themedPrimary,
                ]}
                accessibilityRole="header"
              >
                {renderInlineNodes(block.inlines, key)}
              </Text>
            );

          case 'list':
            return (
              <View key={key} style={styles.listStack}>
                {block.items.map((item, itemIdx) => (
                  <View
                    key={`${key}-i-${itemIdx}`}
                    style={[
                      styles.listRow,
                      item.depth > 0 && { paddingLeft: item.depth * 14 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.listMarker,
                        item.ordered && styles.orderedListMarker,
                        item.depth > 0 && styles.nestedListMarker,
                      ]}
                    >
                      {item.marker}
                    </Text>
                    <View style={styles.listItemBody}>
                      <Text style={styles.paragraphText}>
                        {renderInlineNodes(item.inlines, `${key}-i-${itemIdx}`)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            );

          case 'code_block':
            return (
              <View key={key} style={styles.codeBlockCard}>
                {block.language ? (
                  <View style={styles.codeBlockHeader}>
                    <Text style={styles.codeBlockLang}>{block.language}</Text>
                  </View>
                ) : null}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator
                  nestedScrollEnabled
                  style={styles.horizontalScroll}
                  contentContainerStyle={styles.codeBlockScrollContent}
                >
                  <Text style={styles.codeBlockText} selectable>
                    {block.code}
                  </Text>
                </ScrollView>
              </View>
            );

          case 'table': {
            const colWidths = computeTableColumnWidths(
              block.headers,
              block.rows
            );
            return (
              <ScrollView
                key={key}
                horizontal
                showsHorizontalScrollIndicator
                nestedScrollEnabled
                style={styles.horizontalScroll}
              >
                <View style={styles.tableContainer}>
                  {/* Table Header */}
                  <View style={styles.tableHeaderRow}>
                    {block.headers.map((cellNodes, colIdx) => (
                      <View
                        key={`${key}-h-${colIdx}`}
                        style={[
                          styles.tableCell,
                          { width: colWidths[colIdx] },
                          colIdx < block.headers.length - 1 &&
                            styles.tableCellRightBorder,
                        ]}
                      >
                        <Text style={styles.tableHeaderText}>
                          {renderInlineNodes(cellNodes, `${key}-h-${colIdx}`)}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {/* Table Body Rows */}
                  {block.rows.map((row, rowIdx) => (
                    <View
                      key={`${key}-r-${rowIdx}`}
                      style={[
                        styles.tableBodyRow,
                        rowIdx % 2 === 1 && styles.tableBodyRowAlt,
                        rowIdx < block.rows.length - 1 &&
                          styles.tableRowBottomBorder,
                      ]}
                    >
                      {row.map((cellNodes, colIdx) => (
                        <View
                          key={`${key}-r-${rowIdx}-c-${colIdx}`}
                          style={[
                            styles.tableCell,
                            { width: colWidths[colIdx] },
                            colIdx < row.length - 1 &&
                              styles.tableCellRightBorder,
                          ]}
                        >
                          <Text style={styles.tableCellText}>
                            {renderInlineNodes(
                              cellNodes,
                              `${key}-r-${rowIdx}-c-${colIdx}`
                            )}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          }

          case 'blockquote':
            return (
              <View key={key} style={styles.blockquoteCard}>
                <Text style={styles.blockquoteText}>
                  {renderInlineNodes(block.inlines, key)}
                </Text>
              </View>
            );

          case 'divider':
            return <View key={key} style={styles.dividerLine} />;
        }
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  markdownStack: {
    width: '100%',
    minWidth: 0,
    gap: 10,
  },
  paragraphText: {
    fontFamily: FontFamily.regular,
    fontSize: 16,
    lineHeight: 24,
    color: Colors.onSurface,
    textAlign: 'left',
  },
  heading1: {
    fontFamily: FontFamily.bold,
    fontSize: 19,
    lineHeight: 26,
    letterSpacing: -0.2,
    color: Colors.onSurface,
    marginTop: 4,
  },
  heading2: {
    fontFamily: FontFamily.bold,
    fontSize: 17.5,
    lineHeight: 24,
    letterSpacing: -0.15,
    color: Colors.onSurface,
    marginTop: 4,
  },
  heading3: {
    fontFamily: FontFamily.semiBold,
    fontSize: 16,
    lineHeight: 23,
    color: Colors.onSurface,
    marginTop: 2,
  },
  heading4: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.onSurface,
    marginTop: 2,
  },
  heading5: {
    fontFamily: FontFamily.semiBold,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
  },
  heading6: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0.2,
    color: Colors.onSurfaceVariant,
    marginTop: 2,
  },
  boldText: {
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
  },
  italicText: {
    fontStyle: 'italic',
    color: Colors.onSurfaceVariant,
  },
  inlineCode: {
    fontFamily: MONOSPACE_FONT,
    fontSize: 14,
    backgroundColor: Colors.surfaceContainerLow,
    color: Colors.primaryDark,
  },
  linkText: {
    fontFamily: FontFamily.medium,
    color: Colors.primary,
    textDecorationLine: 'underline',
  },
  listStack: {
    gap: 6,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  listMarker: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15,
    lineHeight: 24,
    minWidth: 12,
    color: Colors.primary,
  },
  orderedListMarker: {
    minWidth: 22,
  },
  nestedListMarker: {
    color: Colors.onSurfaceVariant,
  },
  listItemBody: {
    flex: 1,
    minWidth: 0,
  },
  horizontalScroll: {
    width: '100%',
  },
  codeBlockCard: {
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceContainerLow,
    overflow: 'hidden',
  },
  codeBlockHeader: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: Colors.surfaceContainer,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  codeBlockLang: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Colors.onSurfaceVariant,
  },
  codeBlockScrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  codeBlockText: {
    fontFamily: MONOSPACE_FONT,
    fontSize: 13,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  tableContainer: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceContainerLowest,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceContainerLow,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tableBodyRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceContainerLowest,
  },
  tableBodyRowAlt: {
    backgroundColor: 'rgba(241, 243, 254, 0.45)',
  },
  tableRowBottomBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tableCell: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    justifyContent: 'flex-start',
  },
  tableCellRightBorder: {
    borderRightWidth: 1,
    borderRightColor: Colors.border,
  },
  tableHeaderText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.onSurface,
  },
  tableCellText: {
    fontFamily: FontFamily.regular,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.onSurface,
  },
  blockquoteCard: {
    borderLeftWidth: 3,
    borderLeftColor: Colors.primaryFixedDim,
    paddingLeft: 12,
    paddingVertical: 2,
  },
  blockquoteText: {
    fontFamily: FontFamily.regular,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.onSurfaceVariant,
    textAlign: 'left',
  },
  dividerLine: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 2,
  },
});
