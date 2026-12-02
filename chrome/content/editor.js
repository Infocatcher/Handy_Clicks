var handyClicksEditor = {
	__proto__: handyClicksGlobals,

	delayId: "-delay",

	// "hc-editor-mainTabbox":
	INDEX_SHORTCUT: 0,
	INDEX_TYPE: 1,
	// "hc-editor-funcTabbox":
	INDEX_SHORTCUT_NORMAL: 0,
	INDEX_SHORTCUT_DELAYED: 1,
	// "hc-editor-funcCustomTabbox":
	INDEX_SHORTCUT_CODE: 0,
	INDEX_SHORTCUT_INIT: 1,
	// "hc-editor-customTypeTabbox":
	INDEX_TYPE_DEFINE: 0,
	INDEX_TYPE_CONTEXT: 1,

	types: {
		checkboxes: {
			skipCache: true,
			loadInBackground: true,
			loadJSInBackground: true,
			closePopups: true,
			__proto__: null
		},
		menulists: {
			refererPolicy: [-1, 0, /*1,*/ 2],
			moveTabTo: ["null", "first", "before", "after", "last", "relative"],
			moveWinTo: ["null", "top", "right", "bottom", "left", "sub"],
			winRestriction: [-1, 0, 1, 2], // browser.link.open_newwindow.restriction
			target: ["cur", "win", "tab"], // browser.link.open_newwindow
			position: ["top", "right", "bottom", "left"],
			__proto__: null
		}
	},

	funcOptsLocked: false,
	testMode: false,

	init: function hce_init(reloadFlag) {
		if(this.fxVersion == 1.5) // "relative" is not supported
			this.types.menulists.moveTabTo.pop();
		this.initShortcuts();
		if(!reloadFlag) {
			var type = this.type;
			if(type)
				this.currentType = type;
			this.initExtTypes(type);
			this.loadLabels();
			this.createDelayedFuncTab();
			this.addTestButtons();
			this.delay(this.delayedInit, this, 20);

			var mouseEvt = typeof MouseEvent == "function" // Firefox 11+
				&& ("" + MouseEvent).charAt(0) != "[" // Trick for Firefox <= 2.0
				? new MouseEvent("click")
				: document.createEvent("MouseEvents");
			if(!("getModifierState" in mouseEvt)) { // Works only in Firefox 15+
				var os = this.$("hc-editor-os");
				os.setAttribute("hc_notSupported", "true");
				os.setAttribute("tooltiptext", os.getAttribute("hc_note"));
			}
			if(this.appInfo.OS != "Darwin") {
				var meta = this.$("hc-editor-meta");
				meta.setAttribute("hc_notSupported", "true");
				meta.setAttribute("tooltiptext", meta.getAttribute("hc_note"));
			}

			if(this.fxVersion == 3) { // Trick to show line-through
				var sheet = document.styleSheets[0];
				sheet.insertRule(
					'menuitem[hc_sets="disabled"], menulist[hc_sets="disabled"] > .menulist-label-box\n\
					{ text-decoration: line-through underline; }',
					sheet.cssRules.length
				);
			}
		}
		this.ps.loadSettings(this.src || null);
		this.selectTargetTab(this.isDelayed);
		this.initUI();
		if(!this.type)
			this.typesList.setAttribute("label", " "); // Fix height

		this.ps.oSvc.addObserver(this.setsReloading, this);

		this.setFuncsNotes();
		this.setCompactUI();
		this.pu.oSvc.addObserver(this.prefChanged, this);
		this.checkForCrashBackups(700);
		this.de.addEventListener("keydown", this, true);
	},
	delayedInit: function() {
		this.setTooltip();

		// Fix Ctrl(+Shift)+Tab and Ctrl+PageUp/Ctrl+PageDown navigation in Firefox 52+
		var tabboxProto = this.mainTabbox.__proto__;
		tabboxProto._origHandleEvent = tabboxProto.handleEvent;
		tabboxProto.handleEvent = function(e) {
			if("defaultPrevented" in e && e.defaultPrevented)
				return undefined;
			return this._origHandleEvent.apply(this, arguments);
		};

		var ml = this.$("hc-editor-customType");
		var inp = document.getAnonymousElementByAttribute(ml, "anonid", "input");
		inp.setAttribute("spellcheck", "true");
	},
	destroy: function(reloadFlag) {
		this.wu.markOpenedEditors();
		this.testMode && this.undoTestSettings();
		this._savedShortcutObj = this._savedTypeObj = null;
		if(!reloadFlag && this.storage.get("activeLinkedFiles")) {
			var unwatchLinkedFiles = true;
			var ws = this.wu.wm.getEnumerator("handyclicks:editor");
			while(ws.hasMoreElements()) {
				var w = ws.getNext();
				if(w != window && "_handyClicksInitialized" in w) {
					unwatchLinkedFiles = false; // Found opened editor
					break;
				}
			}
		}
		unwatchLinkedFiles && this.watchLinkedFiles(false); // Will be closed all editors
		this.de.removeEventListener("keydown", this, true);
		window.removeEventListener("focus", this, false);
	},
	watchLinkedFile: function(path, file) {
		this._log("Editor: watchLinkedFile(): " + path);
		var alf = this.storage.get("activeLinkedFiles");
		if(!alf) {
			this.storage.set("activeLinkedFiles", (alf = { __proto__: null }));
			this.watchLinkedFiles(true);
		}
		alf[path] = {
			path: file.path,
			lastModified: file.lastModifiedTime,
			size: file.fileSize,
			__proto__: null
		};
	},
	watchLinkedFiles: function(watch) {
		this._log("Editor: watchLinkedFiles(" + watch + ")");
		if(!watch)
			this.storage.set("activeLinkedFiles", undefined);
		this.wu.forEachBrowserWindow(function(w) {
			w.handyClicks.watchLinkedFiles(watch);
		});
	},
	addTestButtons: function() {
		var df = document.createDocumentFragment();
		df.appendChild(this.ut.createElement("button", {
			id: "hc-editor-buttonTest",
			class: "dialog-button hc-iconic",
			command: "hc-editor-cmd-test",
			onclick: "handyClicksEditor.testSettings(event);",
			hc_key: "hc-editor-key-test"
		}));
		df.appendChild(this.ut.createElement("button", {
			id: "hc-editor-buttonUndo",
			class: "dialog-button hc-iconic",
			command: "hc-editor-cmd-undo",
			hc_key: "hc-editor-key-undo",
			disabled: "true"
		}));
		var delBtn = this.deleteButton;
		delBtn.id = "hc-editor-buttonDelete";
		delBtn.className += " hc-iconic";
		delBtn.setAttribute("hc_key", "hc-editor-key-delete");
		delBtn.parentNode.insertBefore(df, delBtn.nextSibling);
	},
	initShortcuts: function() {
		this.mainTabbox = this.$("hc-editor-mainTabbox");

		var wa = "arguments" in window ? window.arguments : [];
		this.src = wa[0];
		this.editorMode = wa[1];
		this.shortcut = wa[2];
		this.type = wa[3];
		this.isDelayed = wa[4];
		this.customType = null;
		this.customTypeLabel = "";
		var de = this.de = document.documentElement;
		this.applyButton = de.getButton("extra1");
		this.deleteButton = de.getButton("extra2");
		// Will be enabled only in case of changed settings format
		this.applyButton.disabled = true;
	},
	get editorTabIndex() {
		return this.mainTabbox.selectedIndex;
	},
	set editorTabIndex(indx) {
		this.mainTabbox.selectedIndex = indx;
	},
	setsReloading: function(notifyReason) {
		if(notifyReason & this.ps.SETS_RELOADED) {
			this.appendTypesList(true);
			this.dataSaved();
			this.setDialogButtons();
		}
	},
	set applyDisabled(dis) {
		this.applyButton.disabled = dis;
		this.$("hc-editor-cmd-test").setAttribute("disabled", dis);
		dis && this.setTestUndo();
	},
	setTestUndo: function(canUndo) {
		if(canUndo === undefined)
			canUndo = this.ps.hasTestSettings;
		this.$("hc-editor-cmd-undo").setAttribute("disabled", !canUndo);
	},
	selectTargetTab: function hce_selectTargetTab(isDelayed, src, line) {
		this.editorTabIndex = this.editorMode == this.ct.EDITOR_MODE_TYPE
			? this.INDEX_TYPE
			: this.INDEX_SHORTCUT;

		if(isDelayed && !src)
			src = this.ct.EDITOR_SHORTCUT_CODE;
		if(!src)
			return;
		var tabbox, si;
		switch(this.editorMode) {
			default:
			case this.ct.EDITOR_MODE_SHORTCUT:
				this.selectFuncTab(isDelayed);
				tabbox = this.$("hc-editor-funcCustomTabbox" + (isDelayed ? this.delayId : ""));
				si = src == this.ct.EDITOR_SHORTCUT_INIT
						? this.INDEX_SHORTCUT_INIT
						: this.INDEX_SHORTCUT_CODE;
			break;
			case this.ct.EDITOR_MODE_TYPE:
				tabbox = this.$("hc-editor-customTypeTabbox");
				si = src == this.ct.EDITOR_TYPE_CONTEXT
					? this.INDEX_TYPE_CONTEXT
					: this.INDEX_TYPE_DEFINE;
		}
		tabbox.selectedIndex = si;
		if(typeof line != "number" || !isFinite(line))
			return;
		var editor = this.getEditorFromTabbox(tabbox);
		if(!editor)
			return;
		if(this.ps.getSourcePath(editor.value))
			editor.openExternalEditor(line);
		else
			editor.selectLine(line);
	},
	selectFuncTab: function(isDelayed) {
		this.funcTabbox.selectedIndex = isDelayed
			? this.INDEX_SHORTCUT_DELAYED
			: this.INDEX_SHORTCUT_NORMAL;
	},
	get selectedTabbox() {
		var tabbox = this.mainTabbox;
		for(;;) {
			var panel = this.getSelectedPanel(tabbox);
			var tabboxes = panel.getElementsByTagName("tabbox");
			if(!tabboxes.length)
				break;
			tabbox = tabboxes[0];
		}
		return tabbox;
	},
	get selectedEditor() {
		return this.getEditorFromTabbox(this.selectedTabbox);
	},
	insideSelectedPanel: function(node) {
		var tabpanel = this.getNodeFromChild("tabpanel", node);
		var tabpanels = tabpanel.parentNode;
		var selectedPanel = tabpanels.selectedPanel || tabpanels.getElementsByTagName("tabpanel")[0];
		return selectedPanel == tabpanel;
	},
	getSelectedPanel: function(tabbox) {
		return tabbox.selectedPanel
			|| tabbox.getElementsByTagName("tabpanels")[0]
				.getElementsByTagName("tabpanel")[tabbox.selectedIndex];
	},
	isEditor: function(tb) {
		return /(?:^|\s)hcEditor(?:\s|$)/.test(tb.className);
	},
	getEditorFromPanel: function (panel) {
		var tbs = panel.getElementsByTagName("textbox");
		for(var i = 0, l = tbs.length; i < l; ++i) {
			var tb = tbs[i];
			if(this.isEditor(tb))
				return tb;
		}
		return null;
	},
	getEditorFromTabbox: function(tabbox) {
		return this.getEditorFromPanel(this.getSelectedPanel(tabbox));
	},
	getNodeFromChild: function(name, node) {
		for(; node; node = node.parentNode)
			if(node.localName == name)
				return node;
		return null;
	},
	getFloatButton: function(cmd, sourceNode) {
		var tabbox = sourceNode
			? this.getNodeFromChild("tabbox", sourceNode)
			: this.selectedTabbox;
		var toolbar = tabbox.firstChild;
		return toolbar.getElementsByAttribute("command", cmd)[0];
	},
	loadLabels: function() {
		["hc-editor-button", "hc-editor-itemTypes", "hc-editor-func"].forEach(
			this.localizeLabels,
			this
		);
		["ctrl", "shift", "alt", "meta", "os"].forEach(function(mdf) {
			this.$("hc-editor-" + mdf).setAttribute("label", this.ps.keys[mdf]);
		}, this);
		if(this.pu.get("editor.ui.sortInternalTypes"))
			this.sortInternalTypes(true);
		var btnRename = this.$("hc-editor-shortcutRename");
		var btnCancel = this.$("hc-editor-shortcutRenameCancel");
		var w = Math.max(
			btnRename.boxObject.width,
			btnCancel.boxObject.width
		);
		btnRename.style.width = btnCancel.style.width = w + "px";
	},
	sortInternalTypes: function(sort) {
		var sep = this.$("hc-editor-customTypesSep");
		var mis = [];
		for(var mi = sep, i = -1; (mi = mi.nextSibling) && mi.localName != "menuseparator"; ) {
			mis.push(mi);
			if(sort && !("__pos" in mi))
				mi.__pos = ++i;
		}
		var insPos = mi;
		var mp = mi.parentNode;
		mis.sort(function(a, b) {
			return sort
				? a.getAttribute("label").localeCompare(b.getAttribute("label"))
				: a.__pos - b.__pos;
		}).forEach(function(mi) {
			mp.insertBefore(mi, insPos);
		});
	},
	localizeLabels: function(parentId) {
		var ml = this.$(parentId);
		Array.prototype.forEach.call(
			ml.getElementsByTagName("menuitem"),
			function(mi) {
				if(!mi.hasAttribute("hc_extLabel"))
					mi.setAttribute("label", this.getLocalized(mi.getAttribute("label")));
				if(mi.hasAttribute("tooltiptext"))
					mi.setAttribute("tooltiptext", this.getLocalized(mi.getAttribute("tooltiptext")));
			},
			this
		);
		if(this.fxVersion >= 3)
			return;
		// Fix bug in Firefox 1.5 and 2.0
		var si = ml.selectedIndex;
		ml.selectedIndex = null;
		ml.selectedIndex = si;
	},
	createDelayedFuncTab: function() {
		var dTab = this.$("hc-editor-funcPanel").cloneNode(true);
		this.makeDelayedNode(dTab);
		Array.prototype.forEach.call(
			dTab.getElementsByTagName("*"),
			this.makeDelayedNode,
			this
		);
		this.$("hc-editor-funcPanels").appendChild(dTab);
	},
	makeDelayedNode: function(node) {
		if(node.hasAttribute("id"))
			node.id += this.delayId;
		if(node.hasAttribute("control"))
			node.setAttribute("control", node.getAttribute("control") + this.delayId);
	},
	setTooltip: function(delay) {
		if(delay === undefined)
			delay = this.pu.get("delayedActionTimeout");
		var dTab = this.$("hc-editor-funcTabDelayed");
		dTab.tooltipText = delay <= 0
			? dTab.getAttribute("hc_tooltiptextDisabled")
			: dTab.getAttribute("hc_tooltiptext").replace("$n", delay);
	},
	setFuncsNotes: function(show) {
		this.de.setAttribute(
			"hc_showCustomFuncsNotes",
			show === undefined ? this.pu.get("editor.ui.showCustomFuncsNotes") : show
		);
	},
	setCompactUI: function(compact) {
		this.de.setAttribute(
			"hc_compactUI",
			compact === undefined ? this.pu.get("editor.ui.compact") : compact
		);
	},
	prefChanged: function(pName, pVal) {
		if(pName == "enabled")
			this.setTestUndo(false);
		if(pName == "delayedActionTimeout")
			this.setTooltip(pVal);
		else if(pName == "editor.ui.sortInternalTypes")
			this.sortInternalTypes(pVal);
		else if(pName == "editor.ui.showCustomFuncsNotes")
			this.setFuncsNotes(pVal);
		else if(pName == "editor.ui.compact")
			this.setCompactUI(pVal);
		else if(
			pName == "editor.ui.invertWindowTitle"
			|| pName == "sets.treeDrawMode"
		) {
			this.setWinTitle();
			this.setDialogButtons();
		}
	},
	initExtTypes: function(curType) {
		var typesList = this.typesList;
		Array.prototype.forEach.call(
			typesList.getElementsByAttribute("hc_required", "*"),
			function(mi) {
				var ext = mi.getAttribute("hc_required");
				var na = !this.extEnabled(ext);
				if(na) {
					this.markAsExtNA(mi, true);
					if(curType && mi.getAttribute("value") == curType) {
						this.markAsExtNA(typesList, true);
						this.su.checkDarkFont(typesList);
					}
				}
				// Always set labels to match settings window
				Array.prototype.forEach.call(
					this.$("hc-editor-funcPopup").getElementsByAttribute("hc_extLabel", ext),
					function(mi) {
						mi.setAttribute("label", this.su.getExtLabel(mi.getAttribute("label"), na));
					},
					this
				);
			},
			this
		);
	},
	markAsExtNA: function(elt, mark) {
		this.attribute(elt, "hc_extNotAvailable", mark && "true");
		this.attribute(elt, "tooltip",            mark && "hc-editor-labelTip");
		this.attribute(elt, "hc_tooltipWarning",  mark && this.getLocalized("extensionNA"));
	},
	_allowUndo: false,
	initUI: function(allowUndo) {
		this._allowUndo = allowUndo;
		this.initShortcutEditor();
		this.appendTypesList();
		this.initAdditionalOptions();
		this.initCustomTypesEditor(allowUndo ? this.currentCustomType : this.type);
		this.disableUnsupported();
		this._allowUndo = false;

		this.dataSaved();
		this.setWinId();
		this.setWinTitle();
		this.setEditorButtons();
		this.setDialogButtons();
		this.delay(function() { // Wait to ignore initial focus right after window opening
			window.addEventListener("focus", this, false);
		}, this, 10);
	},
	reloadSettings: function() {
		if(!this.hasUnsaved || this.su.confirmReload())
			this.initUI(true);
	},
	handleTabSelect: function(e) {
		if(!("_handyClicksInitialized" in window))
			return;

		var tabs = e.currentTarget;
		if(tabs.parentNode == this.mainTabbox)
			this.editorModeChanged();
		else
			this.setEditorButtons();

		// Don't focus <* noinitialfocus="true">
		// Based on code from chrome://global/content/bindings/tabbox.xml#tabs
		// advanceSelectedTab() -> _selectNewTab()
		var tabbox = tabs.tabbox || tabs.parentNode;
		var selectedPanel = tabbox.selectedPanel;
		var cd = document.commandDispatcher;
		cd.advanceFocusIntoSubtree(selectedPanel);
		for(;;) {
			var fe = cd.focusedElement;
			if(!fe || !fe.hasAttribute("noinitialfocus"))
				break;
			cd.advanceFocus();
		}
	},
	editorModeChanged: function() {
		this.setWinId();
		this.setWinTitle();
		this.setDialogButtons();
		this.setEditorButtons();
	},
	fireEditorChange: function(node) {
		this.fireEvent("HandyClicks:editor:change", node);
	},
	fireEditorFocus: function() {
		this.fireEvent("HandyClicks:editor:focus", top);
	},
	fireEvent: function(type, node) {
		var evt = document.createEvent("Events");
		evt.initEvent(type, true, false);
		node.dispatchEvent(evt);
	},

	setDialogButtons: function() {
		var shModified = this.shortcutUnsaved;
		var typeModified = this.typeUnsaved;
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT: this.applyDisabled = !shModified;   break;
			case this.INDEX_TYPE:     this.applyDisabled = !typeModified;
		}
		this.deleteButton.disabled = !this.canDelete;
		var oldTitle = document.title;
		var newTitle = this.su.createTitle(oldTitle, shModified || typeModified, this.ps.otherSrc);
		if(newTitle != oldTitle)
			document.title = newTitle;
		this.setModifiedTab(this.$("hc-editor-shortcutTab"), shModified);
		this.setModifiedTab(this.$("hc-editor-itemTypeTab"), typeModified);
	},
	setModifiedTab: function(tab, isModified) {
		var label = tab.getAttribute("label");
		var newLabel = this.su.createTitle(label, isModified);
		if(newLabel != label)
			tab.setAttribute("label", newLabel);
	},
	get canDelete() {
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT:
				return !!this.ju.getOwnProperty(this.ps.prefs, this.currentShortcut, this.currentType);
			case this.INDEX_TYPE:
				return this.ps.types.hasOwnProperty(this.currentCustomType);
		}
		return false;
	},

	_savedShortcutObj: null,
	_savedTypeObj: null,
	dataSaved: function() {
		this.shortcutSaved();
		this.typeSaved();
	},
	shortcutSaved: function() {
		this._savedShortcutObj = this.ju.getOwnProperty(this.ps.prefs, this.currentShortcut, this.currentType);
	},
	typeSaved: function() {
		this._savedTypeObj = this.ju.getOwnProperty(this.ps.types, this.currentCustomType);
	},
	get shortcutUnsaved() {
		var curr = this.currentShortcutObj;
		return curr && !this.ps.settingsEquals(this.ps.sortSettings(curr), this._savedShortcutObj);
	},
	get typeUnsaved() {
		var curr = this.currentTypeObj;
		return curr && !this.ps.settingsEquals(this.ps.sortSettings(curr), this._savedTypeObj);
	},
	get hasUnsaved() {
		return this.shortcutUnsaved || this.typeUnsaved;
	},
	get hasUnsavedRename() {
		return this.renameMode && this._shortcutBeforeRename != this.currentShortcut;
	},

	dataChanged: function(e) {
		var trg = e.target;
		var ln = trg.localName;
		if(ln == "tab" || ln == "dialog" || ln == "key")
			return;
		//this.setDialogButtons();
		this.delay(this.setDialogButtons, this, 5);
		if(ln == "textbox" && this.isEditor(trg))
			this.editorChanged(trg);
	},
	_editorTimer: 0,
	_editorLastUpdate: 0,
	editorChanged: function(editor) {
		if(this._editorTimer)
			return;
		this._editorTimer = this.delay(function() {
			this._editorTimer = 0;
			this._editorLastUpdate = Date.now();
			if(this.insideSelectedPanel(editor))
				this.setEditorButtons(editor);
			if(editor.getAttribute("hc_highlightEmpty") == "true")
				this.highlightEmpty(editor);
		}, this, Date.now() - this._editorLastUpdate > 1000 ? 10 : 100);
	},

	setWinId: function() {
		var winId;
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT:
				winId = this.currentShortcut + "-" + (this.currentType || this.ct.EDITOR_NO_TYPE);
			break;
			case this.INDEX_TYPE:
				var type = this.currentCustomType;
				if(type == this.ps.customPrefix) {
					type = this.ps.isCustomType(this.type)
						? this.type
						: this.ct.EDITOR_NO_TYPE;
				}
				winId = "#custom_types-" + type;
		}
		winId += this.ps.otherSrc ? this.ct.OTHER_SRC_POSTFIX : "";
		var winIdProp = this.wu.winIdProp;
		if((window[winIdProp] || null) == winId)
			return;
		window[winIdProp] = winId;
		this.wu.markOpenedEditors();
	},
	switchToSettings: function() {
		var winId = window[this.wu.winIdProp];
		var w = this.wu.openSettings(false, [{ winId: winId }]);
		this.wu.openWindowByType.alreadyOpened && (function wait() {
			if("_handyClicksInitialized" in w)
				w.handyClicksSets.scrollToOpened(winId);
			else
				setTimeout(wait, 5);
		})();
	},
	get inverseDrawMode() {
		return this.pu.get("sets.treeDrawMode") >= 3; // See ps.DRAW_INVERSE*
	},
	setWinTitle: function() {
		var shStr = this.ps.getShortcutStr(this.currentShortcut, true);
		var typeItem = this.typesList.selectedItem; // menulist.label may be wrong on startup!
		if(typeItem) {
			var typeLabel = typeItem.getAttribute("label");
			shStr = this.inverseDrawMode
				? typeLabel + this.ps.spacedSep + shStr
				: shStr + this.ps.spacedSep + typeLabel;
		}
		var typeStr = this.ps.localize(this.$("hc-editor-customType").value)
			|| this.customTypeTb.value;
		if(typeStr)
			typeStr = this.getLocalized("type").replace("%s", typeStr);
		var sep = typeStr ? " | " : "";
		var title = this.editorTabIndex == this.INDEX_TYPE
			? typeStr + sep + shStr
			: shStr + sep + typeStr;
		var oldTitle = document.title;
		var baseTitle = this.su.removeTitleFlags(oldTitle)
			.replace(/\s+\[.+\]\*?$/, "")
			.replace(/^.*? \u2013 /, "");
		var newTitle = this.pu.get("editor.ui.invertWindowTitle")
			? title + " \u2013 " + baseTitle
			: baseTitle + " [" + title + "]";
		if(newTitle != oldTitle)
			document.title = newTitle;
	},
	initShortcutEditor: function() {
		var na = { eventType: "click" };
		var so = this.ju.getOwnProperty(this.ps.prefs, this.shortcut, this.type) || na;
		this.initFuncEditor(so, "");
		this.$("hc-editor-events").value = so.eventType || "__undefined__";
		this.setShortcutRenamer(so == na);

		so = this.ju.getOwnProperty(so, "delayedAction") || {};
		this.initFuncEditor(so, this.delayId);
		this.cantLockFuncOpts = this.cantCopyShortcut;
		this.currentShortcut = this.shortcut;
		this.shortcutSaved();
	},
	initFuncEditor: function(setsObj, delayed, allowUndo) {
		var isCustom = this.ju.getOwnProperty(setsObj, "custom");
		this.selectCustomFunc(isCustom, delayed);
		if(isCustom) {
			const val = allowUndo || this._allowUndo ? "value" : "newValue";
			this.$("hc-editor-funcField" + delayed)[val]  = this.ju.getOwnProperty(setsObj, "action") || " "; // Fix height
			this.$("hc-editor-funcLabel" + delayed).value = this.ju.getOwnProperty(setsObj, "label") || "";

			var initField = this.$("hc-editor-funcInitField" + delayed);
			initField[val] = this.ju.getOwnProperty(setsObj, "init") || "";
			this.highlightEmpty(initField);
		}
		this.initFuncsList(setsObj, delayed);
		var enabled = this.ju.getOwnProperty(setsObj, "enabled");
		this.$("hc-editor-enabled" + delayed).checked = typeof enabled != "boolean" || enabled;
		if(!delayed) {
			this.$("hc-editor-allowMousedown").value = "" + this.ju.getOwnProperty(setsObj, "allowMousedownEvent");
			this.initAdditionalOptions(null, setsObj);
		}
	},
	selectCustomFunc: function(isCustom, delayed) {
		delayed = delayed || "";
		this.$("hc-editor-funcArgsBox"      + delayed).collapsed =  isCustom;
		this.$("hc-editor-funcLabelBox"     + delayed).style.visibility = isCustom ? "" : "hidden";
		this.$("hc-editor-funcCustomTabbox" + delayed).collapsed = !isCustom;
	},
	editCustomType: function(e) {
		if(e.button != 2)
			return;
		var trg = e.target;
		var type = trg.value;
		if(!this.ps.isCustomType(type))
			return;

		var mp = trg.parentNode;
		if("hidePopup" in mp)
			mp.hidePopup();
		this.initCustomTypesEditor(type);
		this.delay(function() { // Trick to prevent context menu for items inside type tab
			this.editorTabIndex = this.INDEX_TYPE;
		}, this);
	},
	initCustomTypesEditor: function(type, to) {
		var cList = this.$("hc-editor-customType");
		var updateUI = this.editorTabIndex == this.INDEX_TYPE;
		var hasUnsaved = !this._allowUndo && (
			this.customType
				? !this.testMode && this._savedTypeObj && !this.ps.settingsEquals(
					this.ps.sortSettings(this.getTypeObj(this.customTypeLabel)),
					this._savedTypeObj
				)
				: this.getCurrentTypeObj(this.customTypeLabel) // Switch from typed unsaved data
		);
		if(hasUnsaved) {
			var customTypeLabel = cList.value;
			cList.value = this.customTypeLabel;
			var res = this.su.notifyUnsaved(
				this.getLocalized("editorUnsavedSwitchWarning"),
				"editor.unsavedSwitchWarning"
			);
			if(res == this.su.PROMPT_CANCEL)
				return false;
			if(res == this.su.PROMPT_SAVE && !this.saveCustomType(true))
				return false;
			cList.value = customTypeLabel;
			updateUI = true;
		}

		if(!to && !type) {
			var sItem = cList.selectedItem;
			type = sItem ? sItem.value : null;
		}
		var enabledElt = this.$("hc-editor-customTypeEnabled");
		var types = this.ps.types;
		var ct = to || types[type];
		if(!this.ju.isObject(ct))
			ct = {};
		enabledElt.checked = typeof ct.enabled == "boolean" ? ct.enabled : true;
		const val = to || this._allowUndo ? "value" : "newValue";
		this.$("hc-editor-customTypeDefine")[val] = ct.define || "";
		var contextField = this.$("hc-editor-customTypeContext");
		contextField[val] = ct.contextMenu || "";
		var hasType = type && types.hasOwnProperty(type);
		this.$("hc-editor-customTypeRenameId").disabled = !hasType;
		if(!to && !hasType)
			return true;
		this.highlightEmpty(contextField);
		if(!to) {
			cList.value = this.customTypeLabel = ct.label || "";
			this.currentCustomType = type;
		}
		this.customType = type;
		this.delay(this.typeSaved, this); // Wait for XBL bindings setup
		this.fireEditorChange(this.$("hc-editor-itemTypePanel"));
		this.setWinId();
		this.setWinTitle();
		updateUI && this.delay(this.setDialogButtons, this);
		return true;
	},
	customTypeLabelChanged: function(it) {
		var val = it.value;
		this.customTypeLabel = val;
		if(it.getElementsByAttribute("label", val).length)
			this.initCustomTypesEditor();
	},
	customTypeLabelChangedDelay: function(it) {
		this.delay(this.customTypeLabelChanged, this, 0, arguments);
	},
	typeFilterTimer: 0,
	customTypeIdFilter: function(e) {
		var trg = e.target;
		if(!this.typeFilterTimer) {
			this.typeFilterTimer = this.delay(function() {
				this.typeFilterTimer = 0;
				this._customTypeIdFilter(trg);
			}, this);
		}
		if(e.type != "keypress")
			return false;
		var key = e.charCode;
		var okChar = !key || key < 32 || e.ctrlKey || e.altKey || e.metaKey || !/[^\w$]/.test(String.fromCharCode(key));
		if(!okChar)
			this.customTypeIdInfo(trg);
		return okChar;
	},
	_customTypeIdFilter: function(node) {
		var val = node.value;
		var re = /[^\w$]/g;
		if(re.test(val)) {
			var editor = node.inputField
				.QueryInterface(Components.interfaces.nsIDOMNSEditableElement)
				.editor
				.QueryInterface(Components.interfaces.nsIPlaintextEditor);
			editor.undo(1);
			val = node.value;

			if(re.test(val)) // Ensure cleaned
				val = node.value = val.replace(re, "");

			this.customTypeIdInfo(node);
		}
		val = this.ps.customPrefix + val;
		var ml = this.$("hc-editor-customType");
		var it = ml.getElementsByAttribute("value", val)[0];
		if(it) {
			ml.selectedItem = it;
			this.initCustomTypesEditor(val);
		}
		else {
			ml.selectedItem = null;
			this.$("hc-editor-customTypeEnabled").checked = true;
			this.$("hc-editor-customTypeRenameId").disabled = true;
			this.delay(this.setWinId, this);
		}
	},
	get customTypeAllowedChars() {
		delete this.customTypeAllowedChars;
		return this.customTypeAllowedChars = this.getLocalized("allowedChars")
			.replace("%s", "a-z, A-Z, 0-9, $, _");
	},
	customTypeIdInfo: function(anchor) {
		this.su.showInfoTooltip(anchor, this.customTypeAllowedChars);
	},
	renameCustomTypeId: function() {
		if(this.editorTabIndex != this.INDEX_TYPE)
			this.editorTabIndex = this.INDEX_TYPE;
		var customPrefix = this.ps.customPrefix;
		var oldVal = this.customTypeTb.value;
		var oldId = customPrefix + oldVal;
		var types = this.ps.types;
		var prefs = this.ps.prefs;
		if(!types.hasOwnProperty(oldId)) { // Nothing to rename
			this.customTypeRequired();
			return;
		}
		var newIdMsg = this.getLocalized("newId");
		var msg = "";
		var re = /[^\w$]/g;
		var newVal = oldVal;
		for(;;) {
			newVal = this.ut.prompt(this.getLocalized("renameId"), msg + newIdMsg, newVal);
			if(!newVal || newVal == oldVal)
				return;
			msg = "";
			if(re.test(newVal)) {
				newVal = newVal.replace(re, "");
				msg += this.customTypeAllowedChars + "\n";
			}
			var newId = customPrefix + newVal;
			if(types.hasOwnProperty(newId)) {
				var label = this.ps.getCustomTypeLabel(newId, types);
				msg += this.getLocalized("idAlreadyExists")
					.replace("%id", label) + "\n";
			}
			if(!msg)
				break;
		}

		this.customTypeTb.value = newVal;

		types[newId] = types[oldId];
		delete types[oldId];

		for(var sh in prefs) if(prefs.hasOwnProperty(sh)) {
			var so = prefs[sh];
			if(!this.ju.isObject(so))
				continue;
			if(!so.hasOwnProperty(oldId))
				continue;
			so[newId] = so[oldId];
			delete so[oldId];
		}

		var otherSrc = this.ps.otherSrc;
		function updateTypeEditors(status) {
			if(status !== undefined && !Components.isSuccessCode(status))
				return;
			const hcEd = "handyClicksEditor";
			this.wu.forEachWindow("handyclicks:editor", function(w) {
				if(hcEd in w && "_handyClicksInitialized" in w) (function() {
					if(this.ps.otherSrc != otherSrc)
						return;
					var upd;
					if(w != window && this.customTypeTb.value == oldVal) {
						this.customTypeTb.value = newVal;
						this.typeSaved();
						upd = true;
					}
					if(this.currentType == oldId) {
						this.currentType = newId;
						this.shortcutSaved();
						upd = true;
					}
					if(upd || w == window) {
						this.setDialogButtons();
						this.setWinId();
					}
				}).call(w[hcEd]);
			}, this);
		}
		if(otherSrc) {
			this.pe.reloadSettings(true);
			updateTypeEditors.call(this);
		}
		else {
			this.pe.saveSettingsObjectsAsync(true, updateTypeEditors, this);
		}
	},
	appendTypesList: function(wasReloaded) {
		var sep = this.$("hc-editor-customTypesSep");
		var typesPopup = sep.parentNode;
		var customTypesPopup = this.$("hc-editor-customTypePopup");
		this.delCustomTypes(typesPopup);
		this.delCustomTypes(customTypesPopup);
		var types = this.ps.types;
		var hideSep = true;
		var _labels = { __proto__: null };
		var sortedTypes = [];
		for(var type in types) if(types.hasOwnProperty(type)) {
			if(!this.ps.isCustomType(type)) {
				this.ut._warn('Invalid custom type id: "' + type + '"');
				continue;
			}
			var to = types[type];
			if(!this.ju.isObject(to)) {
				this.ut._warn('Invalid custom type: "' + type + '" (' + to + ")");
				continue;
			}
			var label = to.label || type;
			var localizedLabel = this.ps.localize(label);
			if(localizedLabel in _labels)
				localizedLabel += " (" + ++_labels[localizedLabel] + ")";
			else
				_labels[localizedLabel] = 1;
			var dis = typeof to.enabled == "boolean" ? !to.enabled : true;
			var notUsed = !this.su.hasSettingsForType(type);
			sortedTypes.push({
				label: label,
				hc_localizedLabel: localizedLabel,
				value: type,
				tooltip: "hc-editor-labelTip",
				hc_tooltipMessage: this.getLocalized("internalId").replace("%id", type),
				hc_tooltipWarning: notUsed ? this.getLocalized("customTypeNotUsed") : "",
				hc_notUsed: notUsed,
				hc_disabled: dis
			});
		}
		var dfTarget = document.createDocumentFragment();
		var dfEdit = document.createDocumentFragment();
		sortedTypes.sort(function(a, b) {
			return a.hc_localizedLabel.localeCompare(b.hc_localizedLabel);
		}).forEach(function(attrs) {
			var mi = this.ut.createElement("menuitem", attrs);
			var _mi = mi.cloneNode(true);
			mi.setAttribute("disabled", attrs.hc_disabled);
			mi.setAttribute("label", attrs.hc_localizedLabel);
			dfTarget.appendChild(mi);
			dfEdit.appendChild(_mi);
			hideSep = false;
		}, this);
		typesPopup.insertBefore(dfTarget, sep);
		customTypesPopup.appendChild(dfEdit);
		sep.hidden = hideSep;
		typesPopup.parentNode.value = this.type || ""; // <menulist>
		this.highlightUsedTypes();
		wasReloaded && this.delay(function() {
			this.typeUsageChanged(this.currentCustomType);
		}, this);
	},
	initLabelTip: function(tt) {
		var tn = document.tooltipNode;
		if(!tn)
			return false;
		if(tn.localName == "button" && tn.parentNode && tn.parentNode.localName == "button")
			tn = tn.parentNode;
		var msg  = tn.getAttribute("hc_tooltipMessage") || "";
		var note = tn.getAttribute("hc_tooltipNote")    || "";
		var wrn  = tn.getAttribute("hc_tooltipWarning") || "";
		var editable = tn.localName == "textbox" && tn.getAttribute("readonly") != "true"
			|| tn.localName == "menulist" && tn.getAttribute("editable") == "true";
		var localizeNote = this.$("hc-editor-labelTip-localize");
		localizeNote.hidden = !!msg || !editable;
		if(!msg && editable) {
			var raw = tn.value || "";
			var localized = raw && this.ps.localize(raw) || "";
			var isLocalized = raw && localized != raw;
			msg = localized || raw;
			if(raw && !isLocalized)
				note = this.getLocalized("notLocalized");
			else if(raw && !/^en/.test(this.ps.locale)) {
				var en = this.ps.localize(raw, true) || "";
				if(en != raw)
					note = en;
			}
		}
		localizeNote.setAttribute("hc_localized", !!isLocalized);
		this.$("hc-editor-labelTip-message").value       = msg;
		this.$("hc-editor-labelTip-note")   .textContent = note;
		this.$("hc-editor-labelTip-warning").textContent = wrn;
		if(this.fxVersion < 3) {
			this.$("hc-editor-labelTip-note")   .value = note;
			this.$("hc-editor-labelTip-warning").value = wrn;
		}
		this.su.checkDarkFont(tt);
		return true;
	},
	showLocalizedLabels: function(mp) {
		var mi = mp.getElementsByAttribute("value", this.currentCustomType)[0] || null;
		if(mi) {
			var label = mp.parentNode.label;
			var mis = mp.getElementsByAttribute("label", label);
			for(var i = mis.length - 1; i >= 0; --i) {
				var mi2 = mis[i];
				if(mi2 != mi) // Trick to edit select items with equals labels
					mi2.setAttribute("label", label + " " + i + "#" + Date.now());
			}
			mi.setAttribute("label", label); // Set new label for auto-selection
		}
		Array.prototype.forEach.call(
			mp.getElementsByTagName("menuitem"),
			function(mi) {
				// Trick: localize real <label> and leave raw value in label attribute
				var lb = document.getAnonymousElementByAttribute(mi, "class", "menu-iconic-text");
				lb.setAttribute("value", mi.getAttribute("hc_localizedLabel"));
			}
		);
	},
	delCustomTypes: function(popup) {
		var mis = popup.getElementsByTagName("menuitem");
		for(var i = mis.length - 1; i >= 0; --i) {
			var mi = mis[i];
			if(this.ps.isCustomType(mi.getAttribute("value")))
				mi.parentNode.removeChild(mi);
		}
	},
	highlightUsedTypes: function() {
		var so = this.ju.getOwnProperty(this.ps.prefs, this.currentShortcut);
		var ml = this.typesList;
		Array.prototype.forEach.call(
			ml.getElementsByTagName("menuitem"),
			function(mi) {
				var to = this.ju.getOwnProperty(so, mi.value);
				var val = this.ps.isOkFuncObj(to)
					? this.ju.getOwnProperty(to, "enabled")
						? "enabled"
						: "disabled"
					: "none";
				mi.setAttribute("hc_sets", val);
			},
			this
		);
		var si = ml.selectedItem;
		si && ml.setAttribute("hc_sets", si.getAttribute("hc_sets"));
	},
	highlightEmpty: function _he(tb) {
		var empty = !tb.textLength;
		if(tb.hasOwnProperty("__highlightedEmpty") && tb.__highlightedEmpty == empty)
			return;
		tb.__highlightedEmpty = empty;
		var tab = tb.__parentTab || (tb.__parentTab = this.getTabForNode(tb));
		tab && tab.setAttribute("hc_empty", empty);
	},
	getTabForNode: function(node, noWarnings) {
		var tabPanel, tabPanels, tabBox;
		for(; (node = node.parentNode); ) {
			var ln = node.localName;
			if(ln == "tabpanel")
				tabPanel = node;
			else if(tabPanel && ln == "tabpanels")
				tabPanels = node;
			else if(tabPanel && ln == "tabbox") {
				tabBox = node;
				break;
			}
		}
		if(!tabPanel || !tabBox) {
			!noWarnings && this.ut._warn("getTabForNode(): <tabpanel> or <tabbox> not found!");
			return null;
		}
		var tabs = tabBox.tabs || tabBox.getElementsByTagNameNS(this.XULNS, "tabs")[0];
		var tabPanelIndx = Array.prototype.indexOf.call(tabPanels.childNodes, tabPanel);
		return tabs.childNodes[tabPanelIndx];
	},
	initFuncsList: function(setsObj, delayed) {
		delayed = delayed || "";
		var action = this.ju.getOwnProperty(setsObj, "action") || null;
		var fList = this.$("hc-editor-func" + delayed);
		fList.value = this.ju.getOwnProperty(setsObj, "custom") // <menulist>
			? "$custom"
			: delayed && !action
				? "$auto"
				: action;
		if(!fList.value) {
			fList.selectedIndex = -1; // Fix for Firefox 2.0
			fList.setAttribute("label", " "); // Fix height
		}
		const type = this.type;
		var hideSep = true;
		Array.prototype.forEach.call(
			this.$("hc-editor-funcPopup" + delayed).childNodes,
			function(it) {
				if(it.localName == "menuseparator") {
					it.hidden = hideSep;
					hideSep = true;
					return;
				}
				if(this.notSupported(type, it)) {
					it.hidden = true;
					return;
				}
				it.hidden = hideSep = false;
			},
			this
		);
		this.addFuncArgs(delayed, setsObj);
	},

	notSupported: function(type, actionItem, supp, app, req) {
		if(actionItem) {
			supp = actionItem.getAttribute("hc_supports");
			app  = actionItem.getAttribute("hc_app");
			req  = actionItem.getAttribute("hc_required");
		}
		return supp && supp.split(/,\s*/).indexOf(type) == -1
			|| app && !this.appSupported(app.split(/,\s*/))
			|| req && !this.extEnabled(req);
	},
	get versComparator() {
		delete this.versComparator;
		return this.versComparator = Components.classes["@mozilla.org/xpcom/version-comparator;1"]
			.getService(Components.interfaces.nsIVersionComparator);
	},
	appSupported: function(apps) {
		return apps.some(function(app) {
			// App Name [MinVersion[ - MaxVersion]]
			if(!/^(.*?)(?:\s+(\d\S*)(?:\s+-\s+(\d\S*))?)?$/.test(app))
				return false;
			var appName    = RegExp.$1;
			var appMinVers = RegExp.$2;
			var appMaxVers = RegExp.$3;
			var info = this.appInfo;
			if(appName != info.name)
				return false;
			if(appMinVers && this.versComparator.compare(appMinVers, info.version) > 0)
				return false;
			if(appMaxVers && this.versComparator.compare(appMaxVers, info.version) < 0)
				return false;
			return true;
		}, this);
	},
	extPackages: {
		FlashGot: "flashgot",
		"Multiple Tab Handler": "multipletab",
		SplitBrowser: "splitbrowser",
		__proto__: null
	},
	extEnabled: function(eName) {
		return this.ut.packageAvailable(this.extPackages[eName]);
	},

	itemTypeChanged: function(type) {
		if(this.ps.isCustomType(type))
			this.initCustomTypesEditor(type);
		this.updateShortcutContext(); // In case of changes using mouse scroll

		var ml = this.typesList;
		var hasNA = ml.hasAttribute("hc_extNotAvailable");
		var typeItem = ml.selectedItem;
		if(!hasNA && typeItem && typeItem.hasAttribute("hc_extNotAvailable"))
			this.markAsExtNA(ml, true);
		else if(hasNA)
			this.markAsExtNA(ml, false);
	},
	initAdditionalOptions: function(iType, setsObj) {
		iType = iType || this.currentType;
		var showImg = iType == "img";
		var showTab = iType == "tab" || iType == "ext_mulipletabs";
		var showCustom = this.ps.isCustomType(iType);
		this.$("hc-editor-funcOpts-img").hidden = !showImg;
		this.$("hc-editor-funcOpts-tab").hidden = !showTab;
		this.$("hc-editor-funcOpts-custom").hidden = !showCustom;
		if(!showImg && !showTab && !showCustom)
			return;
		setsObj = setsObj || this.ju.getOwnProperty(this.ps.prefs, this.shortcut, iType);
		if(showImg) {
			var ignoreLinks = this.ju.getOwnProperty(setsObj, "ignoreLinks") || false;
			this.$("hc-editor-imgIgnoreLinks").checked = ignoreLinks;
			var ignoreSingle = this.ju.getOwnProperty(setsObj, "ignoreSingle") || false;
			this.$("hc-editor-imgIgnoreSingle").checked = ignoreSingle;
		}
		else if(showTab) {
			var excludeBtn = this.ju.getOwnProperty(setsObj, "excludeCloseButton");
			this.$("hc-editor-tabExcludeCloseButton").checked = excludeBtn === undefined ? true : excludeBtn;
		}
		else if(showCustom) {
			var checkOtherTypes = this.ju.getOwnProperty(setsObj, "checkOtherTypes") || false;
			this.$("hc-editor-customCheckOtherTypes").checked = checkOtherTypes;
		}
	},
	addFuncArgs: function(delayed, setsObj) {
		delayed = delayed || "";
		this.$("hc-editor-funcArgs" + delayed).textContent = "";
		var funcsList = this.$("hc-editor-func" + delayed);
		var cFunc = funcsList.value || null;
		var isCustom = cFunc == "$custom";
		this.selectCustomFunc(isCustom, delayed);
		if(!isCustom) {
			var cMi = funcsList.selectedItem;
			var cArgs = cMi && cMi.getAttribute("hc_args");
			cArgs && cArgs.split(/,\s*/).forEach(function(argName) {
				this.addArgControls(argName, delayed, setsObj);
			}, this);
		}
		this.$("hc-editor-funcArgsBox" + delayed).hidden = !cArgs;
		if(this.cantLockFuncOpts)
			this.cantLockFuncOpts = this.cantCopyShortcut;
	},
	addArgControls: function(argName, delayed, so) {
		var argVal = this.ju.getOwnProperty(so, "arguments", argName);
		var argType = this.getArgType(argName);
		argType && this.addControl(argName, argType, argVal, delayed);
	},
	getArgType: function(argName) {
		var types = this.types;
		if(argName in types.checkboxes)
			return "checkbox";
		if(argName in types.menulists)
			return "menulist";
		this.ut._err("Can't get type of \"" + argName + '"');
		return null;
	},
	addControl: function(argName, argType, argVal, delayed) {
		var argContainer = this.ut.createElement("hbox", {
			class: "hc-editor-argsContainer",
			align: "center"
		});
		var elt = this.ut.createElement(argType, {
			hc_argName: argName,
			onclick: "handyClicksEditor.openAboutConfig(event);",
			onkeydown: "handyClicksEditor.openAboutConfig(event);"
		});

		var cfgTt = this.getLocalized("openAboutConfigRightClick");
		switch(argType) {
			case "checkbox":
				var label = this.getLocalized(argName);
				argVal && elt.setAttribute("checked", "true");
				elt.setAttribute("label", label);
				var cfg = this.getAboutConfigEntry(label);
				if(cfg) {
					elt.setAttribute("hc_aboutConfigEntry", cfg);
					elt.setAttribute("tooltiptext", cfgTt);
				}
			break;
			case "menulist":
				// Description:
				argContainer.appendChild(this.ut.createElement("label", {
					value: this.getLocalized(argName)
				}));
				// List of values:
				var mp = document.createElement("menupopup");
				this.types.menulists[argName].forEach(function(val) {
					var label = this.getLocalized(argName + "[" + val + "]");
					var cfg = this.getAboutConfigEntry(label);
					var mi = this.ut.createElement("menuitem", {
						value: val,
						label: label
					});
					if(cfg) {
						mi.setAttribute("hc_aboutConfigEntry", cfg);
						mi.setAttribute("tooltiptext", cfgTt);
						if(!elt.hasAttribute("oncommand")) {
							elt.setAttribute("oncommand", "handyClicksEditor.setAboutConfigTooltip(this);");
							this.delay(this.setAboutConfigTooltip, this, 50, [elt]);
						}
					}
					mp.appendChild(mi);
				}, this);
				elt.setAttribute("value", "" + argVal);
				elt.appendChild(mp);
		}
		argContainer.appendChild(elt);
		this.$("hc-editor-funcArgs" + delayed).appendChild(argContainer);
	},
	getAboutConfigEntry: function(label) {
		return /\(([\w-]+(?:\.[\w-]+)+)\)/.test(label) && RegExp.$1;
	},
	openAboutConfig: function(e) {
		if(
			e.type == "click" && e.button != 2
			|| e.type == "keydown" && !(e.keyCode == e.DOM_VK_F2 && !this.hasModifier(e))
		)
			return;
		var trg = e.target;
		var pName = trg.getAttribute("hc_aboutConfigEntry");
		if(!pName)
			return;
		var mp = trg.parentNode;
		"hidePopup" in mp && mp.hidePopup();
		this.pu.openAboutConfig(pName);
	},
	setAboutConfigTooltip: function(ml) {
		var si = ml.selectedItem;
		if(si && si.hasAttribute("hc_aboutConfigEntry")) {
			ml.setAttribute("hc_aboutConfigEntry", si.getAttribute("hc_aboutConfigEntry"));
			ml.setAttribute("tooltiptext", this.getLocalized("openAboutConfigF2"));
			return;
		}
		ml.removeAttribute("hc_aboutConfigEntry");
		ml.removeAttribute("tooltiptext");
	},

	get currentShortcut() {
		var vals = [];
		["button", "ctrl", "shift", "alt", "meta", "os"].forEach(function(key) {
			var elt = this.$("hc-editor-" + key);
			var val = elt.value || elt.checked;
			if(val || key != "os")
				vals.push(key + "=" + val);
		}, this);
		return vals.join(",");
	},
	set currentShortcut(sh) {
		var btn = sh ? this.ps.getButton(sh) : "0";
		this.$("hc-editor-button").value = btn;
		this.$("hc-editor-events-command").disabled = btn != "0";
		["ctrl", "shift", "alt", "meta", "os"].forEach(function(mdf) {
			this.$("hc-editor-" + mdf).checked = sh && sh.indexOf(mdf + "=true") != -1;
		}, this);
	},
	get funcTabbox() {
		delete this.funcTabbox;
		return this.funcTabbox = this.e("hc-editor-funcTabbox");
	},
	get typesList() {
		delete this.typesList;
		return this.typesList = this.e("hc-editor-itemTypes");
	},
	get currentType() {
		return this.typesList.value || undefined;
	},
	set currentType(type) {
		this.typesList.value = type;
	},
	get customTypeTb() {
		delete this.customTypeTb;
		return this.customTypeTb = this.$("hc-editor-customTypeExtId");
	},
	get currentCustomType() {
		return this.ps.customPrefix + this.customTypeTb.value;
	},
	set currentCustomType(customType) {
		this.customTypeTb.value = this.ps.removeCustomPrefix(customType || "");
		this.checkNotUsedType(customType);
	},
	checkNotUsedType: function(type, updateMenu) {
		var notUsed = !this.su.hasSettingsForType(type);
		var ml = this.$("hc-editor-customType");
		ml.setAttribute("hc_notUsed", notUsed);
		this.delay(function() { // Wait to correctly set tooltip on startup
			var ttNotUsed = notUsed ? this.getLocalized("customTypeNotUsed") : "";
			ml.setAttribute("hc_tooltipWarning", ttNotUsed);
			var mi = updateMenu && ml.getElementsByAttribute("value", type)[0] || null;
			if(mi) {
				mi.setAttribute("hc_tooltipMessage", this.getLocalized("internalId").replace("%id", type));
				mi.setAttribute("hc_tooltipWarning", ttNotUsed);
				mi.setAttribute("hc_notUsed", notUsed);
			}
		}, this, 5);
	},
	typeUsageChanged: function(type) {
		if(type == this.currentCustomType)
			this.checkNotUsedType(type, true);
	},
	get renameMode() {
		return this.de.getAttribute("hc_renameMode") == "true";
	},
	set renameMode(rename) {
		this.attribute(this.de, "hc_renameMode", !!rename);
	},

	loadFuncs: function() {
		if(this.renameMode) {
			this.highlightUsedTypes();
			var alreadyUsed = !!this.ju.getOwnProperty(this.ps.prefs, this.currentShortcut, this.currentType);
			this.setShortcutRenamer(alreadyUsed);
			this.delay(this.updateShortcutContext, this); // In case of unclosed menu
			return;
		}
		var curShortcut = this.currentShortcut;
		var curType = this.currentType;
		if(curShortcut == this.shortcut && curType == this.type)
			return; // Not changed

		if(
			!this.funcOptsLocked // Nothing to lost with fixed options
			//~ todo: we can't use this.shortcutUnsaved because shortcut already changed!
			//~ compare manually? (like in initCustomTypesEditor())
			//&& this.shortcutUnsaved
			&& !this.applyButton.disabled
		) {
			var res = this.su.notifyUnsaved(
				this.getLocalized("editorUnsavedSwitchWarning")
					+ this.getLocalized("lockNote")
					.replace("%r", this.$("hc-editor-shortcutRename").label)
					.replace("%l", this.$("hc-editor-lockFuncOpts").label),
				"editor.unsavedSwitchWarning"
			);
			if(res == this.su.PROMPT_CANCEL) {
				this.currentType = this.type;
				this.currentShortcut = this.shortcut;
				return;
			}
			if(res == this.su.PROMPT_SAVE) {
				this.currentType = this.type;
				this.currentShortcut = this.shortcut;
				if(!this.saveShortcut(false, false, true))
					return;
				this.currentShortcut = curShortcut;
				this.currentType = curType;
			}
		}

		this.shortcut = curShortcut;
		this.type = curType;
		if(this.funcOptsLocked) {
			this.initShortcutEditor(); //~ ugly, ugly, ugly...

			this.cantLockFuncOpts = !this.pasteShortcut(false, this._lockedFuncObj);
			this.pasteShortcut(true, this._lockedFuncObjDelayed);
		}
		else {
			this.initShortcutEditor();
		}
		this.highlightUsedTypes();
		this.disableUnsupported();
		this.setWinId();
		this.setWinTitle();
		this.delay(this.setDialogButtons, this);
		this.delay(this.setEditorButtons, this);
		this.delay(this.updateShortcutContext, this); // In case of unclosed menu

		this.fireEditorChange(this.$("hc-editor-shortcutPanel"));
	},
	showMouseButton: function(btn, e) {
		var hasHandlers = "__mouseDownCounter" in btn;
		btn.__mouseDownCounter = (btn.__mouseDownCounter || 0) + 1;
		var b = e.button;
		btn.setAttribute("hc_button", b);
		var ml = this.$("hc-editor-button");
		ml.setAttribute("hc_previewValue", b);
		var lb = document.getAnonymousElementByAttribute(ml, "class", "menulist-label");
		var origLabel = lb.value;
		var mi = ml.getElementsByAttribute("value", b)[0] || null;
		lb.value = mi && mi.label || b;
		if(hasHandlers)
			return;
		var keyHandler = {
			context: this,
			handleEvent: function(e) {
				switch(e.keyCode) {
					case e.DOM_VK_CONTROL:
						this.showEvent("ctrl", e);
					break;
					case e.DOM_VK_SHIFT:
						this.showEvent("shift", e);
					break;
					case e.DOM_VK_ALT:
					case e.DOM_VK_ALTGR:
						this.showEvent("alt", e);
					break;
					case e.DOM_VK_META:
						this.showEvent("meta", e);
					break;
					case e.DOM_VK_WIN:
						this.showEvent("os", e);
				}
			},
			showEvent: function(mdf, e) {
				this.showModifier(mdf, e.type == "keydown");
			},
			showModifier: function(mdf, on) {
				var cb = this.context.$("hc-editor-" + mdf);
				if(cb.hasAttribute("hc_activeKey") != on)
					this.context.attribute(cb, "hc_activeKey", on);
			}
		};
		var state = {
			ctrl:  e.ctrlKey,
			shift: e.shiftKey,
			alt:   e.altKey,
			meta:  e.metaKey,
			os:    e.getModifierState && e.getModifierState("OS"),
			__proto__: null
		};
		for(var mdf in state)
			keyHandler.showModifier(mdf, state[mdf]);
		window.addEventListener("keydown", keyHandler, true);
		window.addEventListener("keyup", keyHandler, true);
		window.addEventListener("mouseup", function onMouseUp(e) {
			if(--btn.__mouseDownCounter != 0)
				return;
			delete btn.__mouseDownCounter;
			window.removeEventListener("keydown", keyHandler, true);
			window.removeEventListener("keyup", keyHandler, true);
			window.removeEventListener(e.type, onMouseUp, true);
			btn.removeAttribute("hc_button");
			ml.removeAttribute("hc_previewValue");
			lb.value = origLabel;
			for(var mdf in state)
				keyHandler.showModifier(mdf, false);
		}, true);
	},
	setClickOptions: function(e) {
		this.$("hc-editor-button").value = e.button;
		["ctrl", "shift", "alt", "meta"].forEach(function(mdf) {
			this.$("hc-editor-" + mdf).checked = e[mdf + "Key"];
		}, this);
		this.$("hc-editor-os").checked = e.getModifierState && e.getModifierState("OS");
		this.loadFuncs();
	},
	openSettingsMenu: function() {
		this.$("hc-editor-sets").open = true;
	},
	openShortcutsMenu: function(e) {
		if(this.editorTabIndex != this.INDEX_SHORTCUT)
			this.editorTabIndex = this.INDEX_SHORTCUT;
		var menuBtn = this.$("hc-editor-savedShortcuts");
		var open = !menuBtn.open;
		if(open && e) {
			var mp = this.$("hc-editor-savedShortcutsPopup");
			var anchor = e.currentTarget.id == "hc-editor-renameShortcutToolbar"
				? e.currentTarget
				: this.$("hc-editor-shortcutBox");
			var anchorBo = anchor.boxObject;
			mp.__hcXY = {
				x: e.screenX - 32,
				y: anchorBo.screenY + anchorBo.height
			};
		}
		menuBtn.open = open;
		if(open && e && mp)
			delete mp.__hcXY;
	},
	loadSavedShortcuts: function(e) {
		var shortcuts = [];
		var curType = this.currentType;
		var curSh = this.currentShortcut;
		var initSh = this._shortcutBeforeRename || null;
		var prefs = this.ps.prefs;
		var canRename;
		for(var sh in prefs) if(prefs.hasOwnProperty(sh)) {
			var so = prefs[sh];
			if(this.ju.isObject(so) && so.hasOwnProperty(curType)) {
				var fo = so[curType];
				this.ju.isObject(fo) && shortcuts.push({
					hc_shortcut: sh,
					hc_initialShortcut: sh == initSh,
					label: this.ps.getShortcutStr(sh, true),
					type: "radio",
					checked: sh == curSh && (canRename = true),
					acceltext: this.su.getActionLabel(fo),
					hc_sets: fo.enabled ? "" : "disabled"
				});
			}
		}

		var df = document.createDocumentFragment();
		shortcuts.sort(function(a, b) {
			return a.label.localeCompare(b.label);
		}).forEach(function(attrs) {
			df.appendChild(this.ut.createElement("menuitem", attrs));
		}, this);

		var mp = this.$("hc-editor-savedShortcutsPopup");
		if(!df.hasChildNodes()) {
			df.appendChild(this.ut.createElement("menuitem", {
				label: mp.getAttribute("hc_noData"),
				disabled: true
			}));
		}
		else {
			var isRenaming = this.renameMode;
			var insPos = df.firstChild;
			df.insertBefore(this.ut.createElement("menuitem", {
				id: "hc-editor-renameShortcut",
				class: "menuitem-iconic hc-iconic",
				label: isRenaming
					? mp.getAttribute(canRename ? "hc_renameDoneDisabled" : "hc_renameDone")
						.replace("$s", this.ps.getShortcutStr(curSh, true))
					: mp.getAttribute("hc_renameStart"),
				accesskey: mp.getAttribute("hc_renameAccesskey"),
				oncommand: "handyClicksEditor.renameShortcut();",
				tooltiptext: this.$("hc-editor-shortcutRename").tooltipText,
				disabled: isRenaming ? canRename : !canRename
			}), insPos);
			if(isRenaming) df.insertBefore(this.ut.createElement("menuitem", {
				id: "hc-editor-renameShortcut-cancel",
				class: "menuitem-iconic hc-iconic",
				label: mp.getAttribute("hc_renameCancel") + (
					canRename
						? curSh == this._shortcutBeforeRename
							? this.getLocalized("notChanged")
							: this.getLocalized("alreadyUsed")
						: ""
				),
				tooltiptext: this.$("hc-editor-shortcutRenameCancel").tooltipText,
				accesskey: mp.getAttribute("hc_renameCancelAccesskey"),
				oncommand: "handyClicksEditor.renameShortcutCancel();"
			}), insPos);
			df.insertBefore(document.createElement("menuseparator"), insPos);
		}
		mp.textContent = "";
		mp.appendChild(df);

		var xy = mp.__hcXY || null;
		if(xy) {
			delete mp.__hcXY;
			if("openPopup" in mp) // Handle only modern popups (Firefox 4+)
				mp.moveTo(xy.x, xy.y);
		}

		if(!curType)
			this.typeRequired();
	},
	updateShortcutContext: function() {
		if(this.isPopupOpened(this.$("hc-editor-savedShortcutsPopup")))
			this.loadSavedShortcuts();
	},
	isPopupOpened: function(mp) {
		return "open" in mp.parentNode && mp.parentNode.open
			|| !("state" in mp) || mp.state == "open";
	},
	renameShortcutOrID: function() {
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT: this.renameShortcut();     break;
			case this.INDEX_TYPE:     this.renameCustomTypeId();
		}
	},
	setShortcutRenamer: function(nothingToRename) {
		this.$("hc-editor-shortcutRename").disabled = nothingToRename
			|| this.renameMode && this._shortcutBeforeRename == this.currentShortcut;
	},
	renameShortcutCancel: function() {
		this.renameShortcut(false, true);
	},
	renameShortcut: function(onlyRename, forceCancel, syncSave) {
		var renameMode = this.renameMode;
		if(forceCancel && !renameMode)
			return;
		if(this.editorTabIndex != this.INDEX_SHORTCUT)
			this.editorTabIndex = this.INDEX_SHORTCUT;
		var rename = !renameMode;
		if(rename && this.$("hc-editor-shortcutRename").disabled) {
			if(!this.currentType)
				this.typeRequired();
			else
				this.notifyRequiredFields([this.$("hc-editor-savedShortcuts")]);
			return;
		}
		this.renameMode = rename;
		this.mainTabbox.handleCtrlTab = this.mainTabbox.handleCtrlPageUpDown = !rename;
		var act = rename ? addEventListener : removeEventListener;
		act.call(window, "keydown", this.preventAccesskeys, true);
		act.call(window, "command", this.preventCommands, true);
		this.disableTextboxes(rename); // Force prevent focus...
		this.attribute(this.$("hc-editor-cmd-reloadSettings"), "disabled", rename);
		var renameBtn = this.$("hc-editor-shortcutRename");
		renameBtn.label = renameBtn.getAttribute("hc_labelRename" + (rename ? "Done" : ""));
		if(rename) {
			this.$("hc-editor-renameShortcutOverlay").style
				.backgroundColor = getComputedStyle(this.de, null).backgroundColor;
			this.funcOptsLocked && this.lockFuncOpts();
			this._shortcutBeforeRename = this.currentShortcut;
			this._typeBeforeRename = this.currentType;
			this.setShortcutRenamer(true);
			var fe = document.commandDispatcher.focusedElement;
			if(!fe || !fe.hasAttribute("hc_allowInRenameMode") || fe.disabled)
				this.$("hc-editor-shortcutRenameCancel").focus();
			return;
		}
		var sh = this._shortcutBeforeRename;
		var ct = this._typeBeforeRename;
		var newSh = this.currentShortcut;
		this._shortcutBeforeRename = this._typeBeforeRename = null;
		var p = this.ps.prefs;
		var so = this.ju.getOwnProperty(p, newSh, ct);
		if(so || forceCancel) {
			// Don't overwrite: cancel and restore initial shortcut
			this.currentShortcut = sh;
			this.setShortcutRenamer(!this.ju.getOwnProperty(p, sh, ct));
			return;
		}
		this.setShortcutRenamer(!so);
		// Rename shortcut
		var so = this.ju.getOwnProperty(p, sh, ct);
		if(!so) {
			this.ut._err("Shortcut not found: " + sh + " -> " + ct);
			return;
		}
		this.ju.setOwnProperty(p, newSh, ct, so);
		delete p[sh][ct];
		if(this.ju.isEmptyObj(p[sh]))
			delete p[sh];

		this.wu.shortcutRenamed(sh + "-" + ct, newSh + "-" + ct);
		if(onlyRename) // ondialogcancel -> checkSaved()
			return;
		if(syncSave) {
			this.pe.saveSettingsObjects();
			return;
		}

		// Like loadFuncs(), but preserve unsaved data
		this.shortcut = newSh;
		this.setWinId();
		this.setWinTitle();

		if(this.ps.otherSrc)
			this.pe.reloadSettings();
		else
			this.pe.saveSettingsObjectsAsync();
		this.highlightUsedTypes();
		this.shortcutSaved();
		this.setDialogButtons();
	},
	preventAccesskeys: function(e) {
		if(e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey)
			e.preventDefault();
	},
	preventCommands: function(e) {
		var trg = e.target;
		var nn = trg.localName;
		if((nn == "command" || nn == "key") && !trg.hasAttribute("hc_allowInRenameMode")) {
			e.preventDefault();
			e.stopPropagation();
		}
	},
	disableTextboxes: function(disable) {
		var disAttr = "hc_disableInput";
		Array.forEach(document.getElementsByTagName("textbox"), function(tb) {
			if(disable) {
				if(tb.disabled)
					return;
				tb.setAttribute(disAttr, "true");
			}
			else if(tb.hasAttribute(disAttr))
				tb.removeAttribute(disAttr);
			else
				return;
			var inp = document.getAnonymousElementByAttribute(tb, "anonid", "input");
			inp.disabled = disable;
		});
	},
	handleEvent: function(e) {
		if(e.type == "keydown")
			this.keydownHandler(e);
		else if(e.type == "focus")
			this.focusHandler(e);
	},
	keydownHandler: function(e) {
		var code = e.keyCode;
		if(
			code == e.DOM_VK_ESCAPE
			&& !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey
			&& this.renameMode
		) {
			if("defaultPrevented" in e ? e.defaultPrevented : e.getPreventDefault())
				return;
			this.checkSavedRename();
			e.preventDefault();
		}
		else if(
			code == e.DOM_VK_TAB
			&& e.ctrlKey
			&& this.renameMode
		) {
			e.preventDefault();
		}
		else if(e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) { // Tab-like navigation
			if("defaultPrevented" in e ? e.defaultPrevented : e.getPreventDefault())
				return;
			if(code == e.DOM_VK_UP) { // Ctrl+Up
				document.commandDispatcher.rewindFocus();
				e.preventDefault();
			}
			else if(code == e.DOM_VK_DOWN) { // Ctrl+Down
				document.commandDispatcher.advanceFocus();
				e.preventDefault();
			}
		}
		else if(
			code == e.DOM_VK_RETURN // Prevent ondialogaccept
			&& e.target
			&& e.target.localName == "button"
			&& e.target.type == "menu"
		) {
			e.preventDefault();
			e.target.open = true;
		}
	},
	focusHandler: function(e) {
		this.delay(this.setEditorButtons, this);
	},
	loadSavedShortcut: function(e) {
		var mi = e.target;
		var sh = mi.getAttribute("hc_shortcut");
		if(!sh)
			return;
		this.currentShortcut = sh;
		this.loadFuncs();
	},

	lockFuncOpts: function(lock) {
		if(lock === undefined)
			lock = this.lockButton.checked = !this.lockButton.checked;
		if(this.editorTabIndex != this.INDEX_SHORTCUT)
			this.editorTabIndex = this.INDEX_SHORTCUT;

		var so = this._lockedFuncObj = lock && this.copyShortcut(false, true);
		this._lockedFuncObjDelayed   = lock && this.copyShortcut(true,  true);
		if(lock && !so)
			lock = this.lockButton.checked = false;

		this.funcOptsLocked = lock;
		this.$("hc-editor-targetBox").setAttribute("hc_lockedFields", lock);
		this.cantLockFuncOpts = so != false ? !so : this.cantCopyShortcut;
	},
	get lockButton() {
		delete this.lockButton;
		return this.lockButton = this.$("hc-editor-lockFuncOpts");
	},
	get cantLockFuncOpts() {
		return this.lockButton.getAttribute("hc_cantLockFields") == "true";
	},
	set cantLockFuncOpts(val) {
		this.attribute(this.lockButton, "hc_cantLockFields", !!val);
	},

	editCode: function() {
		this.doEditorCommand("hc-editor-cmd-editCode", "openExternalEditor");
	},
	codeToFile: function() {
		this.doEditorCommand("hc-editor-cmd-codeToFile", "codeToFile", function() {
			var editCode = this.getFloatButton("hc-editor-cmd-editCode");
			this.markAs(editCode, "hc_attention", "", 2);
		}, this);
	},
	openEditCodeMenu: function() {
		var tabbox = this.selectedTabbox;
		if(tabbox.collapsed)
			return;
		var editCode = this.getFloatButton("hc-editor-cmd-editCode", tabbox);
		editCode.open = true;
	},
	openScriptsDir: function() {
		var tabbox = this.selectedTabbox;
		if(tabbox.collapsed)
			return;

		var btn = this.getFloatButton("hc-editor-cmd-openScriptsDir", tabbox);
		if(btn)
			btn.disabled = true;

		var editor = this.getEditorFromTabbox(tabbox);
		var path = this.ps.getSourcePath(editor.value);
		var file = path && this.ut.getLocalFile(path);
		if(!file || !file.exists())
			file = this.ps.scriptsDir;
		this.ut.reveal(file);

		if(btn) setTimeout(function() {
			btn.disabled = false;
		}, 300);
	},
	openCode: function() {
		this.doEditorCommand("hc-editor-cmd-openCode", "loadFromFile", true);
		this.checkForCrashBackups(100, true);
	},
	toggleEditCodeMenu: function(e) {
		if(this.hasModifier(e))
			return;
		var menuBtn = e.currentTarget;
		if(e.target != menuBtn)
			return;
		menuBtn.open = !menuBtn.open;
	},
	initEditCodeContext: function(mp) {
		var path = this.getFileDataPath();
		mp.setAttribute("hc_noLinkedFile", path == undefined);
		this.$("hc-editor-cmd-renameFileData").setAttribute("disabled", !path);
		this.$("hc-editor-cmd-removeFileData").setAttribute("disabled", !path);
	},
	handleContextMenuCommand: function(e) {
		var mi = e.target;
		if(
			mi.localName == "menuitem"
			&& mi.getAttribute("disabled") != "true"
			&& !this.hasModifier(e)
		) {
			this.ut.closeMenus(mi);
			mi.doCommand();
		}
	},
	getFileDataPath: function() {
		var tabbox = this.selectedTabbox;
		if(tabbox.collapsed)
			return undefined;
		var editor = this.getEditorFromTabbox(tabbox);
		var path = this.ps.getSourcePath(editor.value);
		if(!path)
			return undefined;
		if(this.ps.otherSrc) {
			if(!this.ps.files.hasOwnProperty(path))
				return "";
		}
		else {
			var file = this.ut.getLocalFile(path);
			if(!file.exists())
				return "";
		}
		var fd = new String(path);
		fd.tabbox = tabbox;
		fd.editor = editor;
		fd.file = file;
		return fd;
	},
	removeFileData: function() {
		var path = this.getFileDataPath();
		if(!path)
			return;
		if(path.file) {
			var confirmed = this.su.confirmCheckPref(
				"sets.removeFileConfirm",
				this.getLocalized("title"),
				this.getLocalized("removeFileConfirm").replace("%f", path),
				window,
				path.tabbox.getElementsByAttribute("command", "hc-editor-cmd-removeFileData")[0]
			);
			if(!confirmed)
				return;
			try {
				path.file.remove(true);
			}
			catch(e) {
				Components.utils.reportError(e);
				this.ut.notifyError(e);
				return;
			}
		}
		else {
			delete this.ps.files[path];
		}
		this.pe.reloadSettings(true);
		this.setAllEditorButtons();
	},
	renameFileData: function(newPath) {
		var path = this.getFileDataPath();
		if(!path)
			return;
		var files = this.ps.files;
		var newFileName = this.getLocalized("newFileName");
		var msg = "";
		newPath = newPath || path;
		for(;;) {
			newPath = this.ut.prompt(this.getLocalized("renameFile"), msg + newFileName, newPath);
			if(!newPath || newPath == path)
				return;
			msg = "";
			var newFile = this.ut.getLocalFile(newPath);
			if(!newFile) {
				msg = this.getLocalized("fileInvalidPath")
					.replace("%p", newPath) + "\n";
				continue;
			}
			if(!this.pe.importAllowed(newFile)) {
				var expPath = newPath + "\n=> " + newFile.path;
				this.ut._warn("Export/import not allowed for " + expPath + this.pe._importPathsInfo);
				msg += this.getLocalized("renameNotAllowed")
					.replace("%f", expPath) + "\n";
			}
			if(path.file ? newFile.exists() : files.hasOwnProperty(newPath)) {
				msg += this.getLocalized("renameAlreadyExists")
					.replace("%f", newPath) + "\n";
			}
			if(!msg)
				break;
		}

		if(path.file) {
			try {
				path.file.moveTo(newFile.parent, newFile.leafName);
			}
			catch(e) {
				Components.utils.reportError(e);
				var err = this.getLocalized("fileCreateError")
					.replace("%p", newPath)
					.replace("%err", e);
				this.ut.notifyError(err);
				this.renameFileData(newPath);
				return;
			}
		}
		else {
			files[newPath] = files[path];
			delete files[path];
		}

		var newCode = "//> " + newPath;
		var firstLine = /^[^\r\n]+(?=[\r\n]|$)/;

		const hcEd = "handyClicksEditor";
		this.wu.forEachWindow("handyclicks:editor", function(w) {
			if(hcEd in w && "_handyClicksInitialized" in w) (function() {
				Array.prototype.forEach.call(
					w.document.getElementsByTagName("textbox"),
					function(tb) {
						if(!this.isEditor(tb))
							return;
						var code = tb.value;
						if(this.ps.getSourcePath(code) == path)
							tb.value = code.replace(firstLine, newCode);
					},
					this
				);
			}).call(w[hcEd]);
		}, this);

		this.pe.forEachCode(this.ps, function(code, o, key) {
			if(this.ps.getSourcePath(code) == path)
				o[key] = code.replace(firstLine, newCode);
		}, this);

		if(path.file)
			this.saveSettings(true);
		else
			this.pe.reloadSettings(true);
	},
	_fdChanged: false,
	_windowClosing: false,
	changedFileData: function(path) {
		this._log("Editor: changedFileData()");
		this.delay(function() {
			this._fdChanged = true;
			this.changedFileDataSync(path);
		}, this);
	},
	changedFileDataSync: function(path) {
		var wSet = this.wu.wm.getMostRecentWindow("handyclicks:settings");
		wSet && wSet.handyClicksSets.changedFileData(path);
		this.setAllEditorButtons();
	},
	changedFile: function(path) {
		var wSet = this.wu.wm.getMostRecentWindow("handyclicks:settings");
		wSet && wSet.handyClicksSets.changedFile(path);
		this.setAllEditorButtons();
	},
	cleanupFilesData: function() {
		if(!this._fdChanged)
			return;
		this._log("cleanupFilesData()");
		this.pe.filterFilesData(this.ps.files) && this.changedFileDataSync();
	},
	createLockedFileData: function(data, size) {
		var _this = this;
		return {
			lastModified: Date.now(),
			size: size || 0,
			data: data || "",
			get _locked() {
				if(window && !window.closed && !_this._windowClosing)
					return true;
				delete this._locked;
				return this._locked = false;
			}
		};
	},
	doEditorCommand: function(btnCmd, cmd/*, arg1, ...*/) {
		var tabbox = this.selectedTabbox;
		if(tabbox.collapsed)
			return;

		var btn = btnCmd && this.getFloatButton(btnCmd, tabbox);
		if(btn)
			btn.disabled = true;

		var editor = this.getEditorFromTabbox(tabbox);
		editor.focus();
		var args = Array.prototype.slice.call(arguments, 2);
		editor[cmd].apply(editor, args);

		if(btn && btn.getAttribute("command") != "hc-editor-cmd-codeToFile") setTimeout(function() {
			btn.disabled = false;
		}, 300);
	},
	setEditorButtons: function(editor) {
		editor = editor || this.selectedEditor;
		var path = editor.textLength <= 1028 // Too long for path? ("//> ".length + PATH_MAX)
			&& this.ps.getSourcePath(editor.value);
		var codeToFileBtn = editor.__codeToFileBtn || (
			editor.__codeToFileBtn = this.getFloatButton("hc-editor-cmd-codeToFile", editor)
		);
		var dis = !!path;
		if(codeToFileBtn.disabled != dis)
			codeToFileBtn.disabled = dis;
		this.delay(function() {
			var editCodeBtn = editor.__editCodeBtn || (
				editor.__editCodeBtn = this.getFloatButton("hc-editor-cmd-editCode", editor)
			);
			var notFound = this.ps.otherSrc
				? path ? !this.ps.files.hasOwnProperty(path) : undefined
				: this.su.linkedFileNotExists(path);
			if(notFound !== undefined)
				editCodeBtn.setAttribute("hc_fileNotFound", !!notFound);
			else
				editCodeBtn.removeAttribute("hc_fileNotFound");
			if(!editCodeBtn.hasAttribute("hc_isDarkFont")) // Only once... for better performance
				this.su.checkDarkFont(editCodeBtn);
			var note = path ? this.getLocalized("contextForFile") : "";
			if(editCodeBtn.getAttribute("hc_tooltipNote") != note)
				editCodeBtn.setAttribute("hc_tooltipNote", note);
			var wrn = notFound ? this.getLocalized("cantEditFile") : "";
			if(editCodeBtn.getAttribute("hc_tooltipWarning") != wrn)
				editCodeBtn.setAttribute("hc_tooltipWarning", wrn);
		}, this, 10);
	},
	setAllEditorButtons: function() {
		this.delay(this.setAllEditorButtonsSync, this);
	},
	setAllEditorButtonsSync: function() {
		const hcEd = "handyClicksEditor";
		this.wu.forEachWindow("handyclicks:editor", function(w) {
			w.setTimeout(function() {
				hcEd in w && w[hcEd].setEditorButtons();
			}, 0);
		}, this);
	},

	hasCrashBackup: false,
	checkForCrashBackups: function(delay, silent) {
		this.delay(this._checkForCrashBackups, this, delay || 500, [silent]);
	},
	_checkForCrashBackups: function(silent) {
		var bakFile = this._hasCrashBackup();
		var hasBak = this.hasCrashBackup = !!bakFile;
		this.attribute(this.de, "hc_hasCrashBackup", hasBak);
		if(bakFile && !silent) {
			var msg = this.getLocalized("hasCrashBackup")
				.replace("%b", this.$("hc-editor-cmd-openCode").getAttribute("label"))
				.replace("%f", bakFile.path);
			this.ut.notifyWarning(msg, { buttons: {
				$openDirectory: function() {
					this.ut.reveal(bakFile);
				}
			}, context: this });
		}
	},
	_hasCrashBackup: function() {
		var tempDir = this.ps._tempDir;
		if(!tempDir)
			return null;
		var activeFiles = this.storage.get("activeTempFiles") || { __proto__: null };
		var entries = tempDir.directoryEntries;
		while(entries.hasMoreElements()) {
			var entry = entries.getNext().QueryInterface(Components.interfaces.nsIFile);
			var fName = entry.leafName;
			if(fName.slice(0, 3) == "hc_" && !(entry.path in activeFiles))
				return entry;
		}
		return null;
	},

	disableUnsupported: function() {
		var isMd = this.$("hc-editor-events").value == "mousedown";
		this.$("hc-editor-funcTabDelayed").setAttribute(
			"hc_disabled",
			isMd || !this.$("hc-editor-enabled").checked || !this.$("hc-editor-enabled" + this.delayId).checked
		);
		const id = "hc-editor-allowMousedown";
		this.$(id + "Label").disabled = this.$(id).disabled = isMd;
	},

	saveSettings: function(applyFlag) {
		if(!applyFlag)
			return this.handleDialogAccept();
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT: return this.saveShortcut(applyFlag);
			case this.INDEX_TYPE:     return this.saveCustomType(applyFlag);
		}
		return false;
	},
	handleDialogAccept: function() {
		if(this.renameMode) // Enter pressed?
			return false;
		var okSh = this.saveShortcut(false, false, false, true);
		var okType = this.saveCustomType(false, false, false, true);
		var ok = okSh && okType;
		this.applySettings(false, false, this.ju.bind(function() {
			if(ok)
				return;
			if(typeof okSh == "function")
				okSh();
			if(typeof okType == "function")
				okType();
			this.dataSaved();
			this.setDialogButtons();
		}, this));
		return ok;
	},
	testSettings: function(e) {
		var invertFocusPref = e && (e.button == 1 || e.button == 0 && this.hasModifier(e));
		if(e && !invertFocusPref)
			return;

		this.$("hc-editor-cmd-test").setAttribute("disabled", "true");
		var ok = false;
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT: ok = this.testShortcut();   break;
			case this.INDEX_TYPE:     ok = this.testCustomType();
		}
		if(!(ok && this.testMode))
			return;
		this.$("hc-editor-cmd-undo").setAttribute("disabled", "false");
		var focus = this.pu.get("editor.testFocusMainWindow");
		if(invertFocusPref ? !focus : focus) {
			var w = this.wu.browserWindow;
			w && w.focus();
		}
	},
	undoTestSettings: function(reloadAll) {
		this.testMode = false;
		this.pe.testSettings(false);
		if(reloadAll) {
			this.ps.loadSettings();
			this.initUI(true);
			this.$("hc-editor-cmd-undo").setAttribute("disabled", "true");
		}
	},
	deleteSettings: function() {
		var deleted;
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT: deleted = this.deleteShortcut();   break;
			case this.INDEX_TYPE:     deleted = this.deleteCustomType();
		}
		deleted && this.su.showInfoTooltip(
			this.deleteButton,
			this.getLocalized("deleteUndo")
				.replace("%b", this.applyButton.label),
			this.su.TOOLTIP_HIDE_DEFAULT,
			this.su.TOOLTIP_OFFSET_ABOVE
		);
	},
	copySettings: function() {
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT: this.copyShortcut();   break;
			case this.INDEX_TYPE:     this.copyCustomType();
		}
	},
	pasteSettings: function() {
		switch(this.editorTabIndex) {
			case this.INDEX_SHORTCUT: this.pasteShortcut();   break;
			case this.INDEX_TYPE:     this.pasteCustomType();
		}
	},
	markAs: function(node, attr, val, count) {
		if(node.hasAttribute(attr) && node.getAttribute(attr) != "true")
			return; // Leave error indication
		(function mark() {
			node.setAttribute(attr, val || "true");
			setTimeout(function() {
				node.removeAttribute(attr);
				--count && setTimeout(mark, 200);
			}, 200);
		})();
	},
	checkSaved: function() {
		var hasUnsaved = this.hasUnsaved;
		var renamed = this.checkSavedRename(hasUnsaved, true);
		if(renamed == this.su.PROMPT_CANCEL)
			return false;
		var res = hasUnsaved ? this.su.notifyUnsaved() : undefined;
		if(res == this.su.PROMPT_CANCEL)
			return false;
		if(res == this.su.PROMPT_SAVE && !this.saveSettings())
			return false;
		if(res == this.su.PROMPT_DONT_SAVE && renamed == this.su.PROMPT_SAVE)
			this.pe.saveSettingsObjects();
		this._windowClosing = true;
		this.cleanupFilesData();
		return true;
	},
	checkSavedRename: function(onlyRename, syncSave) {
		var hasRename = this.hasUnsavedRename;
		var res = hasRename && this.notifyUnsavedRename();
		if(!hasRename || res == this.su.PROMPT_DONT_SAVE)
			this.renameShortcutCancel();
		else if(res == this.su.PROMPT_SAVE)
			this.renameShortcut(onlyRename, false, syncSave);
		return hasRename ? res : this.su.PROMPT_DONT_SAVE;
	},
	checkCanEnable: function(cb) {
		var type = this.currentType;
		if(
			cb.checked
			&& cb.id == "hc-editor-enabled" // Ignore checkbox for delayed action
			&& this.ps.isCustomType(type)
			&& !this.ju.getOwnProperty(this.ps.types, type, "enabled")
		) {
			this.su.showInfoTooltip(
				cb,
				this.getLocalized("cantBeEnabled"),
				this.su.TOOLTIP_HIDE_DEFAULT,
				this.su.TOOLTIP_OFFSET_CURSOR
			);
		}
	},
	notifyUnsavedRename: function() {
		var newSh = this.currentShortcut;
		var alreadyUsed = !!this.ju.getOwnProperty(this.ps.prefs, newSh, this._typeBeforeRename);
		var sh = "\n" + this.ps.getShortcutStr(this._shortcutBeforeRename, true)
			+ "\n\u21d2 " /* "=>" */ + this.ps.getShortcutStr(newSh, true)
			+ (alreadyUsed ? this.getLocalized("alreadyUsed") : "");
		alreadyUsed && this.ut.waitForPromptWindow(function(win) {
			var btn = win.document.documentElement.getButton("accept");
			btn.disabled = true;
		});
		return this.su.notifyUnsaved(
			this.getLocalized("confirmRename") + sh,
			"editor.confirmRename",
			alreadyUsed ? this.su.PROMPT_DONT_SAVE : this.su.PROMPT_SAVE
		);
	},

	saveShortcut: function(applyFlag, testFlag, dontUpdate, saveAll) {
		var sh = this.currentShortcut;
		var type = this.currentType;
		var so = this.currentShortcutObj;

		var typesList = this.typesList;
		var eventsList = this.$("hc-editor-events");
		var funcList = this.$("hc-editor-func");
		if(
			!this.ps.isOkShortcut(sh) // Not needed?
			|| !type || !so
			|| !this.checkMenulist(typesList)
			|| !this.checkMenulist(eventsList)
			|| !this.checkMenulist(funcList)
		) {
			if(saveAll && this.editorTabIndex != this.INDEX_SHORTCUT)
				return true;
			var req = [typesList, eventsList, funcList];
			if(this.$("hc-editor-func").value == "$custom")
				req.push(this.$("hc-editor-funcField"));
			if(this.$("hc-editor-func" + this.delayId).value == "$custom")
				req.push(this.$("hc-editor-funcField" + this.delayId));
			this.highlightRequiredFields(req, true);
			this.ut.alert(
				this.getLocalized("errorTitle"),
				this.getLocalized("editorIncomplete")
			);
			this.highlightRequiredFields(req, false);
			return false;
		}

		this.ju.setOwnProperty(this.ps.prefs, sh, type, so);

		var loadCorrectedSettings = !dontUpdate  && this.ju.bind(function(status) {
			if(status !== undefined && !Components.isSuccessCode(status))
				return;
			var prefs = this.ps.prefs;
			var to = this.ju.getOwnProperty(prefs, sh, type);
			var enabled = this.ju.getOwnProperty(to, "enabled");
			var daEnabled = this.ju.getOwnProperty(to, "delayedAction", "enabled");
			if(typeof daEnabled != "boolean")
				daEnabled = true;
			var enabledItem = this.$("hc-editor-enabled");
			var daEnabledItem = this.$("hc-editor-enabled" + this.delayId);
			if(enabledItem.checked == enabled && daEnabledItem.checked == daEnabled)
				return;
			//~ todo: notify ?
			enabledItem.checked = enabled;
			daEnabledItem.checked = daEnabled;
			this.setDialogButtons();
		}, this);
		if(saveAll)
			return loadCorrectedSettings;
		this.applySettings(testFlag, applyFlag, loadCorrectedSettings);
		applyFlag && this.delay(this.typeUsageChanged, this, 0, [type]);
		return true;
	},
	applySettings: function(testFlag, applyFlag, callback) {
		this.testMode = testFlag; //~ todo: test!
		if(testFlag)
			this.pe.testSettings(true);
		else if(this.ps.otherSrc)
			this.pe.reloadSettings(applyFlag);
		else if(!applyFlag) // ondialogaccept
			this.pe.saveSettingsObjects();
		else {
			this.applyDisabled = true; // Don't wait for callback
			this.pe.saveSettingsObjectsAsync(applyFlag, callback);
			return;
		}
		callback && callback();
	},
	testShortcut: function() {
		return this.saveShortcut(true, true);
	},
	get currentShortcutObj() {
		var so = this.getFuncObj();
		if(!so)
			return null;
		var dso = this.getFuncObj(this.delayId);
		if(dso)
			so.delayedAction = dso;
		else if(dso === null) // Invalid
			return null;
		return so;
	},
	getFuncObj: function(delayed) {
		var isDelayed = !!delayed;
		delayed = delayed || "";
		var fnc = this.$("hc-editor-func" + delayed).value || null;
		var enabled = this.$("hc-editor-enabled" + delayed).checked;
		var evt = this.$("hc-editor-events").value;
		if(!fnc || !isDelayed && !evt)
			return null;
		if(isDelayed && fnc == "$auto" && enabled)
			return undefined;
		var so = { enabled: enabled };
		if(!isDelayed) {
			var amd = this.$("hc-editor-allowMousedown").value;
			if(amd == "true")
				so.allowMousedownEvent = true;
			else if(amd == "false")
				so.allowMousedownEvent = false;
		}
		var isCustom = fnc == "$custom";
		if(isCustom) {
			so.custom = isCustom;
			so.label = this.$("hc-editor-funcLabel" + delayed).value;
			var action = this.$("hc-editor-funcField" + delayed).value;
			if(!action)
				return null;
			so.action = action;
			var init = this.$("hc-editor-funcInitField" + delayed).value;
			if(init)
				so.init = init;
		}
		else {
			so.action = fnc;
			var args = so.arguments = {};
			Array.prototype.forEach.call(
				this.$("hc-editor-funcArgs" + delayed).getElementsByAttribute("hc_argName", "*"),
				function(argElt) {
					// Note: we can't use argElt.checked here, this doesn't work for just added
					// checkboxes, looks like corresponding binding isn't loaded yet.
					var argVal = argElt.getAttribute("value")
						|| argElt.getAttribute("checked") == "true";
					if(typeof argVal == "string") {
						if(argVal == "null")
							argVal = null;
						else if(/^-?\d+$/.test(argVal))
							argVal = +argVal;
					}
					args[argElt.getAttribute("hc_argName")] = argVal;
				},
				this
			);
		}
		so.eventType = isDelayed
			? "__delayed__" // Required for handyClicksPrefSvc.isOkFuncObj()
			: evt;
		if(!isDelayed) {
			var type = this.currentType;
			if(type == "img") {
				so.ignoreLinks  = this.$("hc-editor-imgIgnoreLinks") .checked;
				so.ignoreSingle = this.$("hc-editor-imgIgnoreSingle").checked;
			}
			else if(type == "tab" || type == "ext_mulipletabs") {
				so.excludeCloseButton = this.$("hc-editor-tabExcludeCloseButton").checked;
			}
			else if(this.ps.isCustomType(type)) {
				so.checkOtherTypes = this.$("hc-editor-customCheckOtherTypes").checked;
			}
		}
		return so;
	},
	deleteShortcut: function() {
		var p = this.ps.prefs;
		var sh = this.currentShortcut;
		var ct = this.currentType;
		this.delay(this.typeUsageChanged, this, 0, [ct]);
		if(!this.ju.getOwnProperty(p, sh, ct)) { // Nothing to delete
			this._savedShortcutObj = null;
			this.setDialogButtons();
			return false;
		}
		delete p[sh][ct];
		if(this.ju.isEmptyObj(p[sh]))
			delete p[sh];
		if(this.ps.otherSrc)
			this.pe.reloadSettings();
		else
			this.pe.saveSettingsObjects();
		this.highlightUsedTypes();

		this.shortcutSaved();
		this.setDialogButtons();
		return true;
	},
	get cantCopyShortcut() {
		return !this.$("hc-editor-func").selectedItem;
	},
	copyShortcut: function(isDelayed, dontCopy) {
		if(isDelayed === undefined)
			isDelayed = this.funcTabbox.selectedIndex == this.INDEX_SHORTCUT_DELAYED;
		var delayed = isDelayed ? this.delayId : "";
		var funcs = this.$("hc-editor-func" + delayed);
		var si = funcs.selectedItem;
		if(!si) {
			this.markAs(this.funcTabbox, "hc_copied", "false");
			return null;
		}
		var o = {
			supports: si.getAttribute("hc_supports"),
			app:      si.getAttribute("hc_app"),
			required: si.getAttribute("hc_required"),
			so: this.getFuncObj(delayed)
		};
		if(dontCopy)
			return o;
		this.markAs(this.funcTabbox, "hc_copied");
		return this.storage.set("shortcut", o);
	},
	pasteShortcut: function(isDelayed, stored) {
		stored = stored || this.storage.get("shortcut");
		if(!stored)
			return false;
		var so = stored.so;
		var type = this.currentType;
		if(isDelayed === undefined)
			isDelayed = this.funcTabbox.selectedIndex == this.INDEX_SHORTCUT_DELAYED;
		var cantPasteDefault = so === undefined && !isDelayed;

		if(
			!type
			|| cantPasteDefault
			|| this.notSupported(type, null, stored.supports, stored.app, stored.required)
		) {
			this.markAs(this.funcTabbox, "hc_pasted", "false");
			if(!cantPasteDefault)
				this.typeRequired();
			return false;
		}

		var delayed = isDelayed ? this.delayId : "";
		this.initFuncEditor(so, delayed, true);
		if(!isDelayed)
			this.$("hc-editor-events").value = so.eventType || "__undefined__";

		this.disableUnsupported();
		this.setDialogButtons();
		this.markAs(this.funcTabbox, "hc_pasted");
		return true;
	},
	saveCustomType: function(applyFlag, testFlag, dontUpdate, saveAll) {
		var label = this.$("hc-editor-customType").value;
		var type = this.customTypeTb.value;
		var def = this.$("hc-editor-customTypeDefine").value;
		if(!label || !type || !def) {
			if(saveAll && this.editorTabIndex != this.INDEX_TYPE)
				return true;
			var req = [
				this.$("hc-editor-customType"),
				this.customTypeTb,
				this.$("hc-editor-customTypeDefine")
			];
			this.highlightRequiredFields(req, true);
			this.ut.alert(
				this.getLocalized("errorTitle"),
				this.getLocalized("editorIncomplete")
			);
			this.highlightRequiredFields(req, false);
			return false;
		}
		type = this.ps.customPrefix + type;

		var enabled = this.$("hc-editor-customTypeEnabled").checked;
		var oldTo = this.ps.types[type];
		this.ps.types[type] = this.getTypeObj(label, def, enabled);

		var loadCorrectedSettings = !dontUpdate && this.ju.bind(function(status) {
			if(applyFlag && (!oldTo || oldTo.label != label))
				this.setWinTitle();
			if(status !== undefined && !Components.isSuccessCode(status))
				return;
			var to = this.ps.types[type];
			if(to && to.enabled == enabled && to.label == label) // Looks not changed
				return;
			this.appendTypesList();
			this.setWinTitle(); // Label changed?
			this.setDialogButtons();
		}, this);
		if(saveAll)
			return loadCorrectedSettings;
		this.applySettings(testFlag, applyFlag, loadCorrectedSettings);
		return true;
	},
	onTypeEnabledChange: function(cb) {
		var type = this.currentCustomType;
		var to = this.ju.getOwnProperty(this.ps.types, type);
		if(
			to && to.enabled && !cb.checked
			&& !this.su.confirmTypeAction(type, "typeDisablingWarning")
		)
			cb.checked = true;
	},
	testCustomType: function() {
		return this.saveCustomType(true, true);
	},
	get currentTypeObj() {
		return this.getCurrentTypeObj();
	},
	getCurrentTypeObj: function(label) {
		if(label === undefined)
			label = this.$("hc-editor-customType").value;
		var def = this.$("hc-editor-customTypeDefine").value;
		var cm = this.$("hc-editor-customTypeContext").value;
		return (label || def || cm || this.customTypeTb.value)
			? this.getTypeObj(label, def, undefined, cm || null)
			: null;
	},
	getTypeObj: function(label, def, enabled, cm) {
		return {
			enabled:     enabled !== undefined ? enabled : this.$("hc-editor-customTypeEnabled").checked,
			label:       label   !== undefined ? label   : this.$("hc-editor-customType")       .value,
			define:      def     !== undefined ? def     : this.$("hc-editor-customTypeDefine") .value,
			contextMenu: cm      !== undefined ? cm      : this.$("hc-editor-customTypeContext").value || null
		};
	},
	deleteCustomType: function() {
		var types = this.ps.types;
		var type = this.currentCustomType;
		if(!types.hasOwnProperty(type)) { // Nothing to delete
			this._savedTypeObj = null;
			this.setDialogButtons();
			return false;
		}
		if(!this.su.confirmTypeAction(type, "typeDeletingWarning"))
			return false;
		delete types[type];
		if(this.ps.otherSrc)
			this.pe.reloadSettings();
		else
			this.pe.saveSettingsObjects();
		this.appendTypesList();

		this.typeSaved();
		this.setDialogButtons();
		return true;
	},
	copyCustomType: function() {
		this.storage.set("type", this.getTypeObj());
		this.markAs(this.$("hc-editor-customTypeTabbox"), "hc_copied");
	},
	pasteCustomType: function() {
		var stored = this.storage.get("type");
		if(!stored)
			return;
		var pasted = this.initCustomTypesEditor(null, stored);
		this.setDialogButtons();
		this.markAs(this.$("hc-editor-customTypeTabbox"), "hc_pasted", "" + pasted);
	},

	highlightRequiredFields: function _hl(fields, addFlag, noDelay, force) {
		if(!addFlag && !noDelay) {
			var timer = this.delay(_hl, this, 2500, [fields, false, true]);
			fields.forEach(function(field) {
				field.__timer = timer;
			});
			return;
		}
		function cancelTimer(node) {
			if(node.__timer || 0) {
				addFlag && clearTimeout(node.__timer);
				node.__timer = 0;
			}
		}
		fields.forEach(function(field) {
			if(
				addFlag && !force && field.value
				&& (field.localName != "menulist" || this.checkMenulist(field))
			)
				return;
			cancelTimer(field);
			this.attribute(field, "hc_requiredField", addFlag);
			for(var tab = this.getTabForNode(field); tab; tab = this.getTabForNode(tab, true)) {
				cancelTimer(tab);
				this.attribute(tab, "hc_requiredFieldParentTab", addFlag && tab.getAttribute("selected") != "true");
			}
		}, this);
	},
	notifyRequiredFields: function(fields) {
		this.highlightRequiredFields(fields, true, false, true);
		this.highlightRequiredFields(fields, false);
	},
	typeRequired: function() {
		this.notifyRequiredFields([this.typesList]);
	},
	customTypeRequired: function() {
		this.notifyRequiredFields([this.$("hc-editor-customType"), this.customTypeTb]);
	},
	checkMenulist: function(ml) {
		//~ note: disabled state isn't checked
		if(ml.getAttribute("editable") == "true")
			return !!ml.value;
		return !!ml.selectedItem;
	}
};