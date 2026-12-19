// dom-stub.cjs - a tiny, dependency-free DOM for Node tests.
//
// It is not a browser. It implements just the surface reader/highlight code
// tends to touch: elements with attributes and children, text nodes, Node
// constants, a TreeWalker with NodeFilter, parentElement.closest(), and a
// Range that can extract/insert content. Selectors are compound only
// (tag, #id, .class, [attr], [attr=value], comma groups) - there are no
// descendant/child combinators.
//
// Usage:
//   const { document, Node, NodeFilter } = require('./dom-stub.cjs');

'use strict';

const ELEMENT_NODE = 1;
const ATTRIBUTE_NODE = 2;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;
const PROCESSING_INSTRUCTION_NODE = 7;
const COMMENT_NODE = 8;
const DOCUMENT_NODE = 9;
const DOCUMENT_TYPE_NODE = 10;
const DOCUMENT_FRAGMENT_NODE = 11;

const SHOW_ELEMENT = 0x1;
const SHOW_ATTRIBUTE = 0x2;
const SHOW_TEXT = 0x4;
const SHOW_CDATA_SECTION = 0x8;
const SHOW_PROCESSING_INSTRUCTION = 0x40;
const SHOW_COMMENT = 0x80;
const SHOW_DOCUMENT = 0x100;
const SHOW_DOCUMENT_TYPE = 0x200;
const SHOW_DOCUMENT_FRAGMENT = 0x400;
const SHOW_ALL = 0xffffffff;

const NodeFilter = {
  FILTER_ACCEPT: 1,
  FILTER_REJECT: 2,
  FILTER_SKIP: 3,
  SHOW_ALL,
  SHOW_ELEMENT,
  SHOW_ATTRIBUTE,
  SHOW_TEXT,
  SHOW_CDATA_SECTION,
  SHOW_PROCESSING_INSTRUCTION,
  SHOW_COMMENT,
  SHOW_DOCUMENT,
  SHOW_DOCUMENT_TYPE,
  SHOW_DOCUMENT_FRAGMENT,
};

function showFor(nodeType) {
  switch (nodeType) {
    case ELEMENT_NODE:
      return SHOW_ELEMENT;
    case ATTRIBUTE_NODE:
      return SHOW_ATTRIBUTE;
    case TEXT_NODE:
      return SHOW_TEXT;
    case CDATA_SECTION_NODE:
      return SHOW_CDATA_SECTION;
    case PROCESSING_INSTRUCTION_NODE:
      return SHOW_PROCESSING_INSTRUCTION;
    case COMMENT_NODE:
      return SHOW_COMMENT;
    case DOCUMENT_NODE:
      return SHOW_DOCUMENT;
    case DOCUMENT_TYPE_NODE:
      return SHOW_DOCUMENT_TYPE;
    case DOCUMENT_FRAGMENT_NODE:
      return SHOW_DOCUMENT_FRAGMENT;
    default:
      return 0;
  }
}

// --- selector matching (compound only) -------------------------------------

function matchesCompound(element, compound) {
  const text = compound.trim();
  if (!text) return false;
  // No combinators: bail out on whitespace or > + ~ outside an attribute.
  const outsideAttrs = text.replace(/\[[^\]]*\]/g, '');
  if (/[\s>+~]/.test(outsideAttrs)) return false;

  const tokens = text.match(/^[a-zA-Z][\w-]*|#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || [];
  if (tokens.length === 0) return false;

  const classes = new Set(element.className.split(/\s+/).filter(Boolean));
  for (const token of tokens) {
    if (token[0] === '#') {
      if (element.getAttribute('id') !== token.slice(1)) return false;
    } else if (token[0] === '.') {
      if (!classes.has(token.slice(1))) return false;
    } else if (token[0] === '[') {
      const match = /^\[([\w-]+)(?:([~|^$*]?=)["']?([^"'\]]*)["']?)?\]$/.exec(token);
      if (!match) return false;
      const [, name, op, value] = match;
      const actual = element.getAttribute(name);
      if (actual == null) return false;
      if (op === '=' && actual !== value) return false;
      if (op === '^=' && !actual.startsWith(value)) return false;
      if (op === '$=' && !actual.endsWith(value)) return false;
      if (op === '*=' && !actual.includes(value)) return false;
      if (op === '~=' && !actual.split(/\s+/).includes(value)) return false;
      if (op === '|=' && actual !== value && !actual.startsWith(`${value}-`)) return false;
    } else if (element.localName !== token.toLowerCase()) {
      return false;
    }
  }
  return true;
}

function matchesSelector(element, selector) {
  return String(selector)
    .split(',')
    .some((group) => matchesCompound(element, group));
}

// --- nodes -----------------------------------------------------------------

class Node {
  constructor(nodeType, nodeName, ownerDocument) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.childNodes = [];
  }

  get firstChild() {
    return this.childNodes[0] || null;
  }

  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] || null;
  }

  get nextSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    return siblings[siblings.indexOf(this) + 1] || null;
  }

  get previousSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.childNodes;
    return siblings[siblings.indexOf(this) - 1] || null;
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === ELEMENT_NODE ? this.parentNode : null;
  }

  get textContent() {
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(value) {
    this.childNodes = [];
    if (value != null && value !== '') {
      this.appendChild(this.ownerDocument.createTextNode(String(value)));
    }
  }

  hasChildNodes() {
    return this.childNodes.length > 0;
  }

  appendChild(child) {
    return this.insertBefore(child, null);
  }

  insertBefore(child, reference) {
    if (child.nodeType === DOCUMENT_FRAGMENT_NODE) {
      for (const node of [...child.childNodes]) this.insertBefore(node, reference);
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = reference == null ? this.childNodes.length : this.childNodes.indexOf(reference);
    if (index < 0) throw new Error('insertBefore: reference node is not a child');
    this.childNodes.splice(index, 0, child);
    child.parentNode = this;
    return child;
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index < 0) throw new Error('removeChild: node is not a child');
    this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  cloneNode(deep = false) {
    let copy;
    if (this.nodeType === TEXT_NODE) {
      copy = this.ownerDocument.createTextNode(this.data);
    } else if (this.nodeType === ELEMENT_NODE) {
      copy = this.ownerDocument.createElement(this.localName);
      for (const [name, value] of this.attributes) copy.setAttribute(name, value);
    } else if (this.nodeType === DOCUMENT_FRAGMENT_NODE) {
      copy = this.ownerDocument.createDocumentFragment();
    } else {
      copy = this.ownerDocument.createDocumentFragment();
    }
    if (deep) for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
    return copy;
  }
}

Node.ELEMENT_NODE = ELEMENT_NODE;
Node.ATTRIBUTE_NODE = ATTRIBUTE_NODE;
Node.TEXT_NODE = TEXT_NODE;
Node.CDATA_SECTION_NODE = CDATA_SECTION_NODE;
Node.PROCESSING_INSTRUCTION_NODE = PROCESSING_INSTRUCTION_NODE;
Node.COMMENT_NODE = COMMENT_NODE;
Node.DOCUMENT_NODE = DOCUMENT_NODE;
Node.DOCUMENT_TYPE_NODE = DOCUMENT_TYPE_NODE;
Node.DOCUMENT_FRAGMENT_NODE = DOCUMENT_FRAGMENT_NODE;

class Text extends Node {
  constructor(data, ownerDocument) {
    super(TEXT_NODE, '#text', ownerDocument);
    this.data = String(data);
  }

  get length() {
    return this.data.length;
  }

  get nodeValue() {
    return this.data;
  }

  set nodeValue(value) {
    this.data = String(value);
  }

  get textContent() {
    return this.data;
  }

  set textContent(value) {
    this.data = String(value);
  }

  splitText(offset) {
    const rest = this.data.slice(offset);
    this.data = this.data.slice(0, offset);
    const node = this.ownerDocument.createTextNode(rest);
    if (this.parentNode) this.parentNode.insertBefore(node, this.nextSibling);
    return node;
  }
}

class Element extends Node {
  constructor(tagName, ownerDocument) {
    super(ELEMENT_NODE, String(tagName).toUpperCase(), ownerDocument);
    this.localName = String(tagName).toLowerCase();
    this.tagName = this.nodeName;
    this.attributes = new Map();
  }

  get children() {
    return this.childNodes.filter((node) => node.nodeType === ELEMENT_NODE);
  }

  get childElementCount() {
    return this.children.length;
  }

  get firstElementChild() {
    return this.children[0] || null;
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  setAttribute(name, value) {
    this.attributes.set(String(name), String(value));
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  get id() {
    return this.getAttribute('id') || '';
  }

  set id(value) {
    this.setAttribute('id', value);
  }

  get className() {
    return this.getAttribute('class') || '';
  }

  set className(value) {
    this.setAttribute('class', value);
  }

  get classList() {
    const element = this;
    const list = () => element.className.split(/\s+/).filter(Boolean);
    const write = (values) => {
      element.className = [...new Set(values)].join(' ');
    };
    return {
      get length() {
        return list().length;
      },
      contains: (name) => list().includes(name),
      add: (...names) => write([...list(), ...names]),
      remove: (...names) => write(list().filter((n) => !names.includes(n))),
      toggle: (name) => {
        if (list().includes(name)) {
          write(list().filter((n) => n !== name));
          return false;
        }
        write([...list(), name]);
        return true;
      },
      item: (index) => list()[index] || null,
      toString: () => element.className,
    };
  }

  matches(selector) {
    return matchesSelector(this, selector);
  }

  closest(selector) {
    let node = this;
    while (node && node.nodeType === ELEMENT_NODE) {
      if (matchesSelector(node, selector)) return node;
      node = node.parentElement;
    }
    return null;
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === ELEMENT_NODE) {
          if (matchesSelector(child, selector)) out.push(child);
          walk(child);
        }
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

class DocumentFragment extends Node {
  constructor(ownerDocument) {
    super(DOCUMENT_FRAGMENT_NODE, '#document-fragment', ownerDocument);
  }
}

// --- TreeWalker ------------------------------------------------------------

class TreeWalker {
  constructor(root, whatToShow = SHOW_ALL, filter = null) {
    this.root = root;
    this.whatToShow = whatToShow;
    this.filter = filter;
    this.currentNode = root;
  }

  _accept(node) {
    if (!(this.whatToShow & showFor(node.nodeType))) return NodeFilter.FILTER_SKIP;
    if (!this.filter) return NodeFilter.FILTER_ACCEPT;
    const acceptNode = typeof this.filter === 'function' ? this.filter : this.filter.acceptNode;
    return acceptNode.call(this.filter, node);
  }

  parentNode() {
    let node = this.currentNode;
    while (node && node !== this.root) {
      node = node.parentNode;
      if (node && this._accept(node) === NodeFilter.FILTER_ACCEPT) {
        this.currentNode = node;
        return node;
      }
    }
    return null;
  }

  firstChild() {
    let node = this.currentNode.firstChild;
    while (node) {
      const result = this._accept(node);
      if (result === NodeFilter.FILTER_ACCEPT) {
        this.currentNode = node;
        return node;
      }
      if (result === NodeFilter.FILTER_SKIP && node.firstChild) {
        node = node.firstChild;
        continue;
      }
      node = node.nextSibling;
    }
    return null;
  }

  lastChild() {
    let node = this.currentNode.lastChild;
    while (node) {
      const result = this._accept(node);
      if (result === NodeFilter.FILTER_ACCEPT) {
        this.currentNode = node;
        return node;
      }
      if (result === NodeFilter.FILTER_SKIP && node.lastChild) {
        node = node.lastChild;
        continue;
      }
      node = node.previousSibling;
    }
    return null;
  }

  nextSibling() {
    let node = this.currentNode.nextSibling;
    while (node) {
      const result = this._accept(node);
      if (result === NodeFilter.FILTER_ACCEPT) {
        this.currentNode = node;
        return node;
      }
      node = node.nextSibling;
    }
    return null;
  }

  previousSibling() {
    let node = this.currentNode.previousSibling;
    while (node) {
      const result = this._accept(node);
      if (result === NodeFilter.FILTER_ACCEPT) {
        this.currentNode = node;
        return node;
      }
      node = node.previousSibling;
    }
    return null;
  }

  nextNode() {
    let node = this.currentNode;
    let result = NodeFilter.FILTER_ACCEPT;
    while (true) {
      if (result !== NodeFilter.FILTER_REJECT) {
        let child = node.firstChild;
        while (child) {
          node = child;
          result = this._accept(node);
          if (result === NodeFilter.FILTER_ACCEPT) {
            this.currentNode = node;
            return node;
          }
          if (result === NodeFilter.FILTER_REJECT) break;
          child = node.firstChild;
        }
      }
      let sibling = null;
      let cursor = node;
      while (cursor && cursor !== this.root) {
        if (cursor.nextSibling) {
          sibling = cursor.nextSibling;
          break;
        }
        cursor = cursor.parentNode;
      }
      if (!sibling) return null;
      node = sibling;
      result = this._accept(node);
      if (result === NodeFilter.FILTER_ACCEPT) {
        this.currentNode = node;
        return node;
      }
    }
  }

  previousNode() {
    let node = this.currentNode;
    while (node !== this.root) {
      let sibling = node.previousSibling;
      while (sibling) {
        node = sibling;
        let result = this._accept(node);
        while (result !== NodeFilter.FILTER_REJECT && node.lastChild) {
          node = node.lastChild;
          result = this._accept(node);
        }
        if (result === NodeFilter.FILTER_ACCEPT) {
          this.currentNode = node;
          return node;
        }
        sibling = node.previousSibling;
      }
      node = node.parentNode;
      if (!node) return null;
      if (this._accept(node) === NodeFilter.FILTER_ACCEPT) {
        this.currentNode = node;
        return node;
      }
    }
    return null;
  }
}

// --- Range -----------------------------------------------------------------

function orderMap(root) {
  const map = new Map();
  let index = 0;
  (function walk(node) {
    map.set(node, index);
    index += 1;
    for (const child of node.childNodes) walk(child);
  })(root);
  return map;
}

function maxOrderOf(node, orders, memo = new Map()) {
  if (memo.has(node)) return memo.get(node);
  let max = orders.get(node);
  for (const child of node.childNodes) max = Math.max(max, maxOrderOf(child, orders, memo));
  memo.set(node, max);
  return max;
}

function boundaryOrder(container, offset, orders) {
  if (container.nodeType === TEXT_NODE) {
    return orders.get(container) + offset / (container.length + 1);
  }
  const children = container.childNodes;
  if (offset < children.length) return orders.get(children[offset]) - 0.5;
  return maxOrderOf(container, orders) + 0.999;
}

function commonAncestor(a, b) {
  const ancestors = new Set();
  for (let node = a; node; node = node.parentNode) ancestors.add(node);
  for (let node = b; node; node = node.parentNode) if (ancestors.has(node)) return node;
  return null;
}

class Range {
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument;
    this.startContainer = ownerDocument;
    this.startOffset = 0;
    this.endContainer = ownerDocument;
    this.endOffset = 0;
  }

  get collapsed() {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer() {
    return commonAncestor(this.startContainer, this.endContainer) || this.ownerDocument;
  }

  _compare(aNode, aOffset, bNode, bOffset) {
    const root = commonAncestor(aNode, bNode);
    if (!root) return 0;
    const orders = orderMap(root);
    const a = boundaryOrder(aNode, aOffset, orders);
    const b = boundaryOrder(bNode, bOffset, orders);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  setStart(node, offset) {
    if (this._compare(node, offset, this.endContainer, this.endOffset) > 0) {
      this.endContainer = node;
      this.endOffset = offset;
    }
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node, offset) {
    if (this._compare(node, offset, this.startContainer, this.startOffset) < 0) {
      this.startContainer = node;
      this.startOffset = offset;
    }
    this.endContainer = node;
    this.endOffset = offset;
  }

  setStartBefore(node) {
    this.setStart(node.parentNode, node.parentNode.childNodes.indexOf(node));
  }

  setStartAfter(node) {
    this.setStart(node.parentNode, node.parentNode.childNodes.indexOf(node) + 1);
  }

  setEndBefore(node) {
    this.setEnd(node.parentNode, node.parentNode.childNodes.indexOf(node));
  }

  setEndAfter(node) {
    this.setEnd(node.parentNode, node.parentNode.childNodes.indexOf(node) + 1);
  }

  selectNode(node) {
    this.setStartBefore(node);
    this.setEndAfter(node);
  }

  selectNodeContents(node) {
    this.setStart(node, 0);
    this.setEnd(node, node.nodeType === TEXT_NODE ? node.length : node.childNodes.length);
  }

  collapse(toStart = true) {
    if (toStart) {
      this.endContainer = this.startContainer;
      this.endOffset = this.startOffset;
    } else {
      this.startContainer = this.endContainer;
      this.startOffset = this.endOffset;
    }
  }

  insertNode(node) {
    const container = this.startContainer;
    const offset = this.startOffset;
    if (container.nodeType === TEXT_NODE) {
      const right = container.splitText(offset);
      container.parentNode.insertBefore(node, right);
    } else {
      container.insertBefore(node, container.childNodes[offset] || null);
    }
  }

  extractContents() {
    const fragment = this.ownerDocument.createDocumentFragment();
    let start = this.startContainer;
    let startOffset = this.startOffset;
    let end = this.endContainer;
    let endOffset = this.endOffset;

    if (start === end && start.nodeType === TEXT_NODE) {
      const text = start.data;
      const middle = text.slice(startOffset, endOffset);
      start.data = text.slice(0, startOffset) + text.slice(endOffset);
      if (middle) fragment.appendChild(this.ownerDocument.createTextNode(middle));
      this.setStart(start, startOffset);
      this.setEnd(start, startOffset);
      return fragment;
    }

    // Split a text start so the selected part begins at offset 0.
    if (start.nodeType === TEXT_NODE && startOffset > 0) {
      start = start.splitText(startOffset);
      startOffset = 0;
      this.setStart(start, 0);
    }
    // Split a text end so the selected part ends at the end of the left node.
    if (end.nodeType === TEXT_NODE && endOffset < end.length) {
      end.splitText(endOffset);
      endOffset = end.length;
      this.setEnd(end, endOffset);
    }

    const root = this.commonAncestorContainer;
    const orders = orderMap(root);
    const startOrder = boundaryOrder(start, startOffset, orders);
    const endOrder = boundaryOrder(end, endOffset, orders);
    const memo = new Map();
    const move = [];

    (function walk(node) {
      for (const child of [...node.childNodes]) {
        const order = orders.get(child);
        const max = maxOrderOf(child, orders, memo);
        if (order >= startOrder && max <= endOrder) {
          move.push(child);
        } else if (max >= startOrder && order <= endOrder) {
          walk(child);
        }
      }
    })(root);

    for (const node of move) {
      node.parentNode.removeChild(node);
      fragment.appendChild(node);
    }

    this.setStart(start, startOffset);
    this.setEnd(start, startOffset);
    return fragment;
  }

  toString() {
    if (this.collapsed) return '';
    const clone = this.ownerDocument.createDocumentFragment();
    const root = this.commonAncestorContainer;
    const orders = orderMap(root);
    const startOrder = boundaryOrder(this.startContainer, this.startOffset, orders);
    const endOrder = boundaryOrder(this.endContainer, this.endOffset, orders);
    const memo = new Map();
    (function walk(node) {
      for (const child of [...node.childNodes]) {
        const order = orders.get(child);
        const max = maxOrderOf(child, orders, memo);
        if (order >= startOrder && max <= endOrder) {
          clone.appendChild(child.cloneNode(true));
        } else if (max >= startOrder && order <= endOrder) {
          walk(child);
        }
      }
    })(root);
    return clone.textContent;
  }
}

// --- document --------------------------------------------------------------

class Document extends Node {
  constructor() {
    super(DOCUMENT_NODE, '#document', null);
    this.ownerDocument = this;
  }

  createElement(tagName) {
    return new Element(tagName, this);
  }

  createTextNode(data) {
    return new Text(data, this);
  }

  createDocumentFragment() {
    return new DocumentFragment(this);
  }

  createTreeWalker(root, whatToShow = SHOW_ALL, filter = null) {
    return new TreeWalker(root, whatToShow, filter);
  }

  createRange() {
    return new Range(this);
  }

  get documentElement() {
    return this.children[0] || null;
  }
}

Document.prototype.querySelectorAll = Element.prototype.querySelectorAll;
Document.prototype.querySelector = Element.prototype.querySelector;

function createDocument() {
  return new Document();
}

const document = createDocument();

module.exports = {
  Node,
  NodeFilter,
  Text,
  Element,
  DocumentFragment,
  Document,
  TreeWalker,
  Range,
  document,
  createDocument,
};
