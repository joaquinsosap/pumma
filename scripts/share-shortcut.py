"""Makes public/PUMMA.shortcut, the Apple Shortcut that puts PUMMA in an iPhone's share menu. On a Mac:

    python3 scripts/share-shortcut.py

It asks for the phone code while it is added, so the same file is for everybody and holds nothing of anybody.
It sends what an app shares to /api/share, shows the rows that come back, and sends the pressed one to /api/share/place.
It never opens the link and never asks for its page: "Get Name" and its kind would.

A shortcut that is on a phone never updates by itself. The fields it sends and reads (lib/share/phone-request.ts),
and the rows it knows by their words (lib/share/menu.ts), have to keep working for the ones already out there.
"""
import pathlib, plistlib, subprocess, tempfile, uuid

OUT = pathlib.Path(__file__).parent.parent / "public" / "PUMMA.shortcut"
IS, STARTS_WITH, CONTAINS, MORE_THAN = 4, 8, 99, 2
INPUT = {"Type": "ExtensionInput"}
OBJ = "\ufffc"
actions = []


def act(name, output=None, **params):
    """Adds an action. Gives back what later actions use to point at its result."""
    ref = {"OutputUUID": str(uuid.uuid5(uuid.NAMESPACE_URL, f"pumma-{len(actions)}")).upper(), "Type": "ActionOutput", "OutputName": output or name}
    if output:
        params["UUID"] = ref["OutputUUID"]
    actions.append({"WFWorkflowActionIdentifier": f"is.workflow.actions.{name}", "WFWorkflowActionParameters": params})
    return ref


def var(ref):
    return {"Value": ref, "WFSerializationType": "WFTextTokenAttachment"}


def text(*parts):
    said, at = "", {}
    for part in parts:
        if isinstance(part, str):
            said += part
        else:
            at["{%d, 1}" % len(said)] = part
            said += OBJ
    return {"Value": {"string": said, "attachmentsByRange": at}, "WFSerializationType": "WFTextTokenString"}


def named(name):
    return {"Type": "Variable", "VariableName": name}


class when:
    """An "If". `other()` starts its "Otherwise"."""

    def __init__(self, ref, how, than):
        self.group = str(uuid.uuid5(uuid.NAMESPACE_URL, f"pumma-if-{len(actions)}")).upper()
        value = {"WFNumberValue": str(than)} if how == MORE_THAN else {"WFConditionalActionString": than}
        self.start = dict(WFControlFlowMode=0, WFCondition=how, WFInput={"Type": "Variable", "Variable": var(ref)}, **value)

    def __enter__(self):
        act("conditional", GroupingIdentifier=self.group, **self.start)
        return self

    def other(self):
        act("conditional", GroupingIdentifier=self.group, WFControlFlowMode=1)

    def __exit__(self, *_):
        act("conditional", GroupingIdentifier=self.group, WFControlFlowMode=2)


def post(path, **fields):
    items = [{"WFItemType": 0, "WFKey": text(key), "WFValue": text(value)} for key, value in fields.items()]
    return act("downloadurl", "Contents of URL", WFURL=text(address, path), WFHTTPMethod="POST", WFHTTPBodyType="JSON", ShowHeaders=False,
               WFJSONValues={"Value": {"WFDictionaryFieldValueItems": items}, "WFSerializationType": "WFDictionaryFieldValue"})


def plain(ref):
    """The same as text. An "If" on a value from an answer or a list forgets what to compare it with."""
    return act("gettext", "Text", WFTextActionText=text(ref))


def field(answer, key):
    return act("getvalueforkey", "Dictionary Value", WFInput=var(answer), WFGetDictionaryValueType="Value", WFDictionaryKey=key)


def notify(ref):
    # No title: iOS already writes the shortcut's name above it.
    act("notification", WFNotificationActionBody=text(ref), WFNotificationActionSound=False)


def alert(title, *said):
    act("alert", WFAlertActionTitle=title, WFAlertActionMessage=text(*said), WFAlertActionCancelButtonShown=False)


def stop_unless_pumma(answer, title, *said):
    """Ends the shortcut in words when something else answered, like the proxy while PUMMA restarts.
    Without it the next step stops at "Conversion Error"."""
    with when(plain(answer), CONTAINS, '"say"') as pumma:
        pumma.other()
        alert(title, *said)
        act("exit")


# The code, typed or pasted into this first action while the shortcut is added.
code = act("gettext", "Text", WFTextActionText="")
length = act("count", "Count", WFCountType="Characters", Input=var(code))
with when(length, MORE_THAN, 0) as has_code:
    has_code.other()
    alert("No phone code yet", "Delete this shortcut, and add it again from PUMMA: Settings, Share from your phone.")
    act("exit")

shared = plain(INPUT)
halves = act("text.split", "Split Text", text=text(code), WFTextSeparator="Custom", WFTextCustomSeparator="#")
address = act("getitemfromlist", "Item from List", WFInput=var(halves), WFItemSpecifier="First Item")

# A request that gets no answer stops the shortcut here, and iOS says why. Nothing is kept on the phone for later:
# its files are in iCloud Drive, and with that off any step on a file stops the shortcut too.
answer = post("/api/share", code=code, text=shared)
stop_unless_pumma(answer, "Not saved", "PUMMA is not answering. Share it again in a minute.")
state = plain(field(answer, "state"))
say = field(answer, "say")

with when(state, IS, "choose") as saved:
    rows = field(answer, "rows")
    row = plain(act("choosefromlist", "Chosen Item", WFInput=var(rows), WFChooseFromListActionPrompt=text(say)))
    act("setvariable", WFVariableName="Row", WFInput=var(row))
    with when(row, STARTS_WITH, "Say why"):
        why = act("ask", "Provided Input", WFAskActionPrompt="Why did you keep it?", WFInputType="Text")
        act("setvariable", WFVariableName="Why", WFInput=var(why))
    with when(row, CONTAINS, "my tags"):
        every = field(answer, "all")
        tag = act("choosefromlist", "Chosen Item", WFInput=var(every), WFChooseFromListActionPrompt="Which tag?")
        act("setvariable", WFVariableName="Row", WFInput=var(tag))
    placed = post("/api/share/place", code=code, id=field(answer, "id"), pick=named("Row"), words=named("Why"))
    stop_unless_pumma(placed, "Saved, without that", "PUMMA is not answering. What you shared is in it already.")
    notify(field(placed, "say"))
    saved.other()
    with when(state, IS, "done") as done:
        notify(say)
        done.other()
        alert("Not saved", say)

workflow = {
    "WFWorkflowClientVersion": "2700.0.4", "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 463140863, "WFWorkflowIconGlyphNumber": 59771},
    "WFWorkflowTypes": ["ActionExtension"],
    "WFWorkflowInputContentItemClasses": ["WFURLContentItem", "WFStringContentItem", "WFRichTextContentItem", "WFSafariWebPageContentItem"],
    "WFWorkflowOutputContentItemClasses": [], "WFWorkflowHasShortcutInputVariables": True, "WFWorkflowHasOutputFallback": False,
    "WFQuickActionSurfaces": [],
    "WFWorkflowNoInputBehavior": {"Name": "WFWorkflowNoInputBehaviorShowError", "Parameters": {"Error": "Press Share in any app and pick PUMMA."}},
    "WFWorkflowImportQuestions": [{"ActionIndex": 0, "Category": "Parameter", "ParameterKey": "WFTextActionText", "DefaultValue": "",
                                   "Text": "Paste your phone code from PUMMA"}],
    "WFWorkflowActions": actions,
}

with tempfile.TemporaryDirectory() as folder:
    unsigned = pathlib.Path(folder) / "PUMMA.shortcut"
    unsigned.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY))
    signed = pathlib.Path(folder) / "signed.shortcut"
    # Apple signs it, which is what lets anybody add it. It needs a connection.
    subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", str(unsigned), "--output", str(signed)], check=True)
    OUT.write_bytes(signed.read_bytes())
print(f"{OUT} ({OUT.stat().st_size} bytes, {len(actions)} actions)")
