using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using UnityEditor;
using UnityEngine;
using UnityEngine.UI;

namespace Kammelna.EditorTools
{
    /// <summary>Protocol and native save boundaries. Runs against the actual presentation implementation.</summary>
    public static class KammelnaOnlineTests
    {
        private const BindingFlags Fields = BindingFlags.Instance | BindingFlags.NonPublic;
        private const BindingFlags Methods = BindingFlags.Instance | BindingFlags.Static | BindingFlags.NonPublic;
        private static readonly List<string> Results = new List<string>();
        private static int _failures;

        [MenuItem("Kammelna/Run Online Presentation Tests")]
        public static void RunBatch()
        {
            Results.Clear();
            _failures = 0;
            const string saveKey = "kammelna.save.v1", wallpaperKey = "kammelna.wallpaper.v1";
            bool hadSave = PlayerPrefs.HasKey(saveKey), hadNote = PlayerPrefs.HasKey(saveKey + ".note");
            bool hadWallpaper = PlayerPrefs.HasKey(wallpaperKey);
            string save = PlayerPrefs.GetString(saveKey), note = PlayerPrefs.GetString(saveKey + ".note");
            string wallpaper = PlayerPrefs.GetString(wallpaperKey);
            Font oldBody = UiKit.BodyFont, oldDisplay = UiKit.DisplayFont;
            GameObject probe = new GameObject("Online presentation regression probe");
            probe.SetActive(false); // Do not start Awake, audio, a canvas, or a bot coroutine.
            KammelnaGame game = probe.AddComponent<KammelnaGame>();
            try
            {
                Run("Only a valid redacted player view is accepted", () =>
                {
                    Require(Valid(Fixture(4)), "Baseline publicGame view must be accepted");
                    OnlineRoomView full = Fixture(4);
                    full.game.hand = new[] { "c7", "c8", "c9", "c10", "cj", "cq", "ck", "ca", "d7" };
                    Require(!Valid(full), "A nine-card/all-hands payload must be rejected");
                    full = Fixture(4); full.game.hand = new[] { "c7", "c7" }; full.game.counts[0] = 2;
                    Require(!Valid(full), "Duplicate cards must be rejected");
                    full = Fixture(4); full.game.actions[0].card = "sa";
                    Require(!Valid(full), "An action cannot expose another hand's card");
                    full = Fixture(4); full.game.turn = 1;
                    Require(!Valid(full), "A different seat's action list must be rejected");
                    full = Fixture(4); full.game.hand = null;
                    Require(!Valid(full), "A missing hand must not become an empty playable hand");
                });
                Run("Real service JSON decodes and round-trips through Unity inline serialization", () =>
                {
                    string[] phases = { null, "bidding", "playing", "playing", "roundEnd" };
                    int[] hands = { 0, 5, 8, 7, 0 };
                    for (int i = 0; i < WireRoomJson.Length; i++)
                    {
                        OnlineRoomView wire = Decode(WireRoomJson[i]);
                        string serialized = JsonUtility.ToJson(wire);
                        OnlineRoomView roundTrip = Decode(serialized);
                        Require(wire.code == roundTrip.code && wire.seat == roundTrip.seat,
                            "Unity round-trip changed room identity at fixture " + i);
                        if (i == 0)
                        {
                            Require(wire.game == null && roundTrip.game == null,
                                "A waiting room's absent game became a fabricated game");
                            continue;
                        }
                        Require(wire.game.phase == phases[i] && wire.game.hand.Length == hands[i],
                            "Service fixture did not retain its phase/private hand at index " + i);
                        Require(roundTrip.game.version == wire.game.version && roundTrip.game.hand.Length == hands[i],
                            "Unity round-trip changed the service game at fixture " + i);
                        Require((wire.game.lastTrick == null) == (roundTrip.game.lastTrick == null) &&
                            (wire.game.contract == null) == (roundTrip.game.contract == null) &&
                            (wire.game.result == null) == (roundTrip.game.result == null),
                            "An absent optional object changed meaning at fixture " + i);
                        if (i < 3) Require(wire.game.lastTrick == null && wire.game.result == null,
                            "A new deal must not invent a previous trick or round result");
                        else Require(wire.game.lastTrick.cards.Length == 4 && wire.game.lastTrick.number == (i == 3 ? 1 : 8),
                            "An actual completed trick was discarded");
                        if (i == 1) Require(wire.game.contract == null, "Initial bidding must have no contract");
                        if (i == 4) Require(wire.game.result != null && wire.game.result.points.Length == 2,
                            "A completed round lost its score");
                    }
                    OnlineRoomView fixture = Decode(JsonUtility.ToJson(Fixture(21)));
                    Require(fixture.game.version == 21 && fixture.game.lastTrick == null && fixture.game.result == null,
                        "Default optional objects produced by JsonUtility were not restored to absence");
                });
                Run("Decoder rejects nonempty malformed optional objects", () =>
                {
                    OnlineRoomView invalid = Fixture(7);
                    invalid.game.lastTrick = new OnlineLastTrick { number = 1, cards = new OnlineTrickCard[0] };
                    RequireDecodeRejected(JsonUtility.ToJson(invalid), "A numbered trick with no cards was erased");
                    invalid = Fixture(7); invalid.game.tricksDone = 1;
                    invalid.game.lastTrick = new OnlineLastTrick { cards = new OnlineTrickCard[0] };
                    RequireDecodeRejected(JsonUtility.ToJson(invalid), "A missing trick after play was erased");
                    invalid = Fixture(7);
                    invalid.game.lastTrick = new OnlineLastTrick { cards = new[] { new OnlineTrickCard { seat = 0, card = "d7" } } };
                    RequireDecodeRejected(JsonUtility.ToJson(invalid), "A partially populated trick was erased");
                });
                Run("Malformed nested table data is rejected before rendering", () =>
                {
                    OnlineRoomView broken = Fixture(4);
                    broken.game.bids = new OnlineBidView[] { null };
                    Require(!Valid(broken), "A null bid would interrupt rendering before its acknowledgement");
                    broken = Fixture(4); broken.game.actions[0].card = null;
                    Require(!Valid(broken), "A card action needs a card in the player's hand");
                    broken = Fixture(4);
                    broken.game.actions = new[] { broken.game.actions[0], broken.game.actions[0] };
                    Require(!Valid(broken), "Repeated action IDs must not create ambiguous controls");
                    broken = Fixture(4); broken.game.score[0] = float.NaN;
                    Require(!Valid(broken), "A non-finite score must not reach a table label");
                    broken = Fixture(4);
                    broken.game.trick = new[] { new OnlineTrickCard { seat = 1, card = "d7" },
                        new OnlineTrickCard { seat = 1, card = "s7" } };
                    Require(!Valid(broken), "Two played cards cannot occupy the same seat");
                    broken = Fixture(4);
                    broken.game.trick = new[] { new OnlineTrickCard { seat = 1, card = "c7" } };
                    Require(!Valid(broken), "A played card cannot still belong to the viewer's hand");
                    broken = Fixture(4); broken.game.lastTrick = new OnlineLastTrick { cards = null };
                    Require(!Valid(broken), "An incomplete previous trick must not replace the current view");
                    broken = Fixture(4);
                    broken.game.lastTrick = new OnlineLastTrick { winner = 2, cards = new[] {
                        new OnlineTrickCard { seat = 0, card = "d7" }, new OnlineTrickCard { seat = 1, card = "d8" },
                        new OnlineTrickCard { seat = 2, card = "da" }, new OnlineTrickCard { seat = 3, card = "dk" } } };
                    Require(Valid(broken), "A complete previous trick must remain valid");
                });
                Run("Turn countdown uses service time and monotonic elapsed time", () =>
                {
                    const long serviceNow = 1796587200000L, deadline = serviceNow + 60000L;
                    Require((int)Call(null, "OnlineSecondsRemaining", deadline, serviceNow, 500d, 500d) == 60,
                        "Countdown must start at the service deadline irrespective of the device calendar");
                    Require((int)Call(null, "OnlineSecondsRemaining", deadline, serviceNow, 500d, 520.25d) == 40,
                        "Countdown must decrease with elapsed monotonic time");
                    Require((int)Call(null, "OnlineSecondsRemaining", deadline, serviceNow, 500d, 561d) == 0,
                        "An expired turn must not display a negative value");
                });
                Run("A newer poll does not acknowledge an in-flight native action", () =>
                {
                    GameObject tableProbe = new GameObject("Pending action table probe");
                    tableProbe.SetActive(false);
                    KammelnaGame table = tableProbe.AddComponent<KammelnaGame>();
                    Font previousBody = UiKit.BodyFont, previousDisplay = UiKit.DisplayFont;
                    try
                    {
                        RectTransform content = new GameObject("Table content", typeof(RectTransform)).GetComponent<RectTransform>();
                        content.SetParent(tableProbe.transform, false); content.sizeDelta = new Vector2(1080f, 1920f);
                        SoundManager sound = tableProbe.AddComponent<SoundManager>(); sound.Init();
                        UiKit.BodyFont = Resources.Load<Font>("Fonts/HacenLiner");
                        UiKit.DisplayFont = Resources.Load<Font>("Fonts/Sukar");
                        Set(table, "_content", content); Set(table, "_sound", sound);
                        Set(table, "_onlineActive", true); Set(table, "_onlineRoom", Fixture(20));
                        Set(table, "_onlinePending", true);
                        table.ApplyOnlineState(JsonUtility.ToJson(Fixture(21)));
                        Require(((OnlineRoomView)Get(table, "_onlineRoom")).game.version == 21,
                            "The latest server view must still be applied while an action is in flight");
                        Require((bool)Get(table, "_onlinePending"),
                            "Polling unlocked the native controls before the request completed");
                        // The action boundary is independent of a mounted canvas.
                        Set(table, "_dynamic", null);
                        table.OnlineActionFinished("");
                        Require(!(bool)Get(table, "_onlinePending"), "The browser acknowledgement did not unlock the controls");
                    }
                    finally
                    {
                        UnityEngine.Object.DestroyImmediate(tableProbe);
                        UiKit.BodyFont = previousBody; UiKit.DisplayFont = previousDisplay;
                    }
                });
                Run("Public DTOs cannot retain private deck or all-hands fields", () =>
                {
                    Type[] types = { typeof(OnlineRoomView), typeof(OnlineGameView), typeof(OnlineContract),
                        typeof(OnlineRoundResult), typeof(OnlineActionView), typeof(OnlinePlayerView) };
                    foreach (Type type in types)
                        foreach (FieldInfo field in type.GetFields(BindingFlags.Public | BindingFlags.Instance))
                        {
                            Require(field.Name != "hands" && field.Name != "deck" && field.Name != "stock" && field.Name != "rng",
                                "Private authority field in " + type.Name + ": " + field.Name);
                            Require(field.FieldType != typeof(BalootEngine) && field.FieldType != typeof(BalootEngine.State),
                                "Public view must not contain an offline authority object");
                        }
                    string json = JsonUtility.ToJson(Fixture(4));
                    json = json.Replace("\"version\":4", "\"version\":4,\"hands\":[[\"sa\"]],\"deck\":[\"sk\"],\"rng\":123");
                    string roundTrip = JsonUtility.ToJson(JsonUtility.FromJson<OnlineRoomView>(json));
                    Require(!roundTrip.Contains("\"hands\"") && !roundTrip.Contains("\"deck\"") && !roundTrip.Contains("\"rng\""),
                        "Unknown private server fields must not survive deserialization");
                });
                Run("Late polling revisions never replace the current online table", () =>
                {
                    OnlineRoomView newer = Fixture(12);
                    Set(game, "_onlineActive", true); Set(game, "_onlineRoom", newer);
                    Set(game, "_onlinePending", true); Set(game, "_onlineError", "");
                    string olderJson = JsonUtility.ToJson(Fixture(11));
                    Require(Decode(olderJson).game.version == 11, "The stale fixture must be a valid decoded view");
                    game.ApplyOnlineState(olderJson);
                    Require(ReferenceEquals(Get(game, "_onlineRoom"), newer), "Older response replaced current room");
                    Require((bool)Get(game, "_onlinePending") && (string)Get(game, "_onlineError") == "",
                        "The stale update was rejected as malformed instead of preserving the in-flight request");
                });
                Run("Malformed JSON preserves the current table and its saved game", () =>
                {
                    string baseline = new BalootEngine(2401, 0).SaveToString();
                    PlayerPrefs.SetString(saveKey, baseline);
                    OnlineRoomView before = Fixture(12);
                    Set(game, "_onlineActive", true); Set(game, "_onlineRoom", before);
                    game.ApplyOnlineState("{\"game\":");
                    Require(ReferenceEquals(Get(game, "_onlineRoom"), before), "Invalid JSON destroyed the current room");
                    Require(PlayerPrefs.GetString(saveKey) == baseline, "Invalid JSON changed the offline save");
                });
                Run("Every seat sees self below, partner above, and unique opponent positions", () =>
                {
                    int[][] expected = { new[] { 0, 1, 2, 3 }, new[] { 3, 0, 1, 2 },
                        new[] { 2, 3, 0, 1 }, new[] { 1, 2, 3, 0 } };
                    for (int own = 0; own < 4; own++)
                        for (int seat = 0; seat < 4; seat++)
                            Require((int)Call(null, "RelativeOnlineSeat", seat, own) == expected[own][seat],
                                "Seat rotation changed for viewer " + own + ", seat " + seat);
                });
                Run("Online saves are blocked while offline saves still round-trip", () =>
                {
                    string baseline = new BalootEngine(321, 0).SaveToString();
                    BalootEngine offline = new BalootEngine(654, 0);
                    PlayerPrefs.SetString(saveKey, baseline); Set(game, "_engine", offline);
                    Set(game, "_onlineActive", true); Call(game, "SaveGame");
                    Require(PlayerPrefs.GetString(saveKey) == baseline, "An online view overwrote the offline save");
                    Set(game, "_onlineActive", false); Call(game, "SaveGame");
                    Require(PlayerPrefs.GetString(saveKey) == offline.SaveToString(), "Offline save no longer persists");
                    Require(BalootEngine.FromSaveString(PlayerPrefs.GetString(saveKey)) != null, "Offline save cannot resume");
                    game.LeaveOnlineGame();
                    Require(ReferenceEquals(Get(game, "_engine"), offline), "Repeated online shutdown destroyed an offline table");
                });
                Run("Returning from an online room keeps the existing offline save", () =>
                {
                    string baseline = new BalootEngine(987, 0).SaveToString();
                    PlayerPrefs.SetString(saveKey, baseline);
                    RectTransform content = new GameObject("Menu content", typeof(RectTransform)).GetComponent<RectTransform>();
                    content.SetParent(probe.transform, false); content.sizeDelta = new Vector2(1080f, 1920f);
                    SoundManager sound = probe.AddComponent<SoundManager>(); sound.Init();
                    UiKit.BodyFont = Resources.Load<Font>("Fonts/HacenLiner");
                    UiKit.DisplayFont = Resources.Load<Font>("Fonts/Sukar");
                    Set(game, "_content", content); Set(game, "_sound", sound);
                    Set(game, "_onlineActive", true); Set(game, "_onlineRoom", Fixture(20));
                    game.LeaveOnlineGame();
                    Require(!(bool)Get(game, "_onlineActive") && Get(game, "_onlineRoom") == null,
                        "Online callbacks could still address the prior room after shutdown");
                    Require(PlayerPrefs.GetString(saveKey) == baseline, "Returning home replaced the offline game");
                });
                Run("Wallpaper choices use original native sprites and reject arbitrary paths", () =>
                {
                    string[] ids = { "classic", "majlis", "bait-shaar", "garden", "abha" };
                    Image background = new GameObject("Test background", typeof(RectTransform), typeof(Image)).GetComponent<Image>();
                    background.transform.SetParent(probe.transform, false);
                    Set(game, "_tableBackground", background);
                    foreach (string id in ids)
                    {
                        Sprite expected = Resources.Load<Sprite>("Art/Wallpapers/" + id);
                        Require(expected != null, "Native wallpaper sprite missing: " + id);
                        game.SetWallpaper(id);
                        Require(background.sprite == expected && PlayerPrefs.GetString(wallpaperKey) == id,
                            "Wallpaper was not applied to the actual table image: " + id);
                    }
                    Sprite last = background.sprite;
                    game.SetWallpaper("../unapproved/path");
                    Require(background.sprite == last && PlayerPrefs.GetString(wallpaperKey) == "abha",
                        "Unknown wallpaper changed the table or preference");
                    Require(Resources.Load<Sprite>("Art/Table/button").border != Vector4.zero,
                        "Recovered control must retain its original nine-slice border");
                });
            }
            finally
            {
                Set(game, "_onlineActive", true); // OnDestroy must not save the test's offline engine.
                UnityEngine.Object.DestroyImmediate(probe);
                Restore(saveKey, hadSave, save); Restore(saveKey + ".note", hadNote, note);
                Restore(wallpaperKey, hadWallpaper, wallpaper); PlayerPrefs.Save();
                UiKit.BodyFont = oldBody; UiKit.DisplayFont = oldDisplay;
            }
            string directory = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "BuildReports"));
            Directory.CreateDirectory(directory);
            string report = "Kammelna online presentation regressions\n" + DateTime.UtcNow.ToString("o") + "\n\n" +
                string.Join("\n", Results.ToArray()) + "\n\nchecks=" + Results.Count + " failures=" + _failures + "\n";
            File.WriteAllText(Path.Combine(directory, "online-presentation-test-report.txt"), report, new UTF8Encoding(false));
            Debug.Log(report);
            if (_failures > 0) throw new Exception("Online presentation regressions failed: " + _failures);
            Debug.Log("KAMMELNA_ONLINE_PRESENTATION_TESTS_OK checks=" + Results.Count);
        }
        // Exact public-room JSON from the actual service in an isolated test store.
        // Covers waiting, bidding, pre-trick play, a completed trick and round end.
        // Do not construct these wire fixtures with JsonUtility.ToJson.
        private static readonly string[] WireRoomJson = {
            // waiting
            @"{""code"":""M8P4H4G4W6QF"",""name"":""طاولة اختبار المفسر"",""gameType"":""baloot"",""visibility"":""public"",""locked"":false,""hostId"":""fixture-player-0"",""status"":""waiting"",""seat"":0,""matchId"":null,""players"":[{""id"":""fixture-player-0"",""name"":""لاعب تجريبي 1"",""bot"":false,""seat"":0,""online"":true},{""id"":""fixture-player-1"",""name"":""لاعب تجريبي 2"",""bot"":false,""seat"":1,""online"":true},{""id"":""fixture-player-2"",""name"":""لاعب تجريبي 3"",""bot"":false,""seat"":2,""online"":true},{""id"":""fixture-player-3"",""name"":""لاعب تجريبي 4"",""bot"":false,""seat"":3,""online"":true}],""game"":null,""chat"":[],""turnDeadline"":0,""rankingEligible"":false,""unrankedReason"":null,""autoMoves"":[],""serverTime"":1796587200000}",
            // initial-bidding
            @"{""code"":""M8P4H4G4W6QF"",""name"":""طاولة اختبار المفسر"",""gameType"":""baloot"",""visibility"":""public"",""locked"":false,""hostId"":""fixture-player-0"",""status"":""playing"",""seat"":0,""matchId"":""XUVWUQD8RPIJ"",""players"":[{""id"":""fixture-player-0"",""name"":""لاعب تجريبي 1"",""bot"":false,""seat"":0,""online"":true},{""id"":""fixture-player-1"",""name"":""لاعب تجريبي 2"",""bot"":false,""seat"":1,""online"":true},{""id"":""fixture-player-2"",""name"":""لاعب تجريبي 3"",""bot"":false,""seat"":2,""online"":true},{""id"":""fixture-player-3"",""name"":""لاعب تجريبي 4"",""bot"":false,""seat"":3,""online"":true}],""game"":{""version"":1,""phase"":""bidding"",""score"":[0,0],""target"":152,""winner"":-1,""dealer"":3,""turn"":0,""handNumber"":1,""bidRound"":1,""upcard"":""d9"",""contract"":null,""hand"":[""dk"",""dq"",""s10"",""s8"",""s7""],""counts"":[5,5,5,5],""bids"":[],""trick"":[],""lastTrick"":null,""tricksDone"":0,""trickCounts"":[0,0],""declared"":[false,false,false,false],""meldWinner"":-1,""melds"":[[],[],[],[]],""balootAnnounced"":false,""balootSeat"":-1,""result"":null,""history"":[],""event"":{""seat"":-1,""text"":""توزيعة 1"",""type"":""deal"",""id"":1},""log"":[{""seat"":-1,""text"":""توزيعة 1"",""type"":""deal"",""id"":1}],""actions"":[{""id"":""1:pass"",""kind"":""pass"",""label"":""بس""},{""id"":""1:sun"",""kind"":""sun"",""label"":""صن""},{""id"":""1:hokm:d"",""kind"":""hokm"",""label"":""حكم ♦"",""suit"":""d""}]},""chat"":[],""turnDeadline"":1796587260000,""rankingEligible"":true,""unrankedReason"":null,""autoMoves"":[],""serverTime"":1796587200000}",
            // contract-playing-before-trick
            @"{""code"":""M8P4H4G4W6QF"",""name"":""طاولة اختبار المفسر"",""gameType"":""baloot"",""visibility"":""public"",""locked"":false,""hostId"":""fixture-player-0"",""status"":""playing"",""seat"":0,""matchId"":""XUVWUQD8RPIJ"",""players"":[{""id"":""fixture-player-0"",""name"":""لاعب تجريبي 1"",""bot"":false,""seat"":0,""online"":true},{""id"":""fixture-player-1"",""name"":""لاعب تجريبي 2"",""bot"":false,""seat"":1,""online"":true},{""id"":""fixture-player-2"",""name"":""لاعب تجريبي 3"",""bot"":false,""seat"":2,""online"":true},{""id"":""fixture-player-3"",""name"":""لاعب تجريبي 4"",""bot"":false,""seat"":3,""online"":true}],""game"":{""version"":2,""phase"":""playing"",""score"":[0,0],""target"":152,""winner"":-1,""dealer"":3,""turn"":0,""handNumber"":1,""bidRound"":1,""upcard"":""d9"",""contract"":{""mode"":""sun"",""suit"":"""",""buyer"":0,""receiver"":0,""ashkal"":false,""multiplier"":1,""closed"":false,""doubler"":-1},""hand"":[""dk"",""dq"",""d9"",""h10"",""s10"",""sq"",""s8"",""s7""],""counts"":[8,8,8,8],""bids"":[{""seat"":0,""text"":""صن""}],""trick"":[],""lastTrick"":null,""tricksDone"":0,""trickCounts"":[0,0],""declared"":[false,false,false,false],""meldWinner"":-1,""melds"":[[],[],[],[]],""balootAnnounced"":false,""balootSeat"":-1,""result"":null,""history"":[],""event"":{""seat"":0,""text"":""صن"",""type"":""contract"",""id"":2},""log"":[{""seat"":-1,""text"":""توزيعة 1"",""type"":""deal"",""id"":1},{""seat"":0,""text"":""صن"",""type"":""bid"",""id"":2},{""seat"":0,""text"":""صن"",""type"":""contract"",""id"":2}],""actions"":[{""id"":""2:card:dk"",""kind"":""card"",""label"":""dk"",""card"":""dk""},{""id"":""2:card:dq"",""kind"":""card"",""label"":""dq"",""card"":""dq""},{""id"":""2:card:d9"",""kind"":""card"",""label"":""d9"",""card"":""d9""},{""id"":""2:card:h10"",""kind"":""card"",""label"":""h10"",""card"":""h10""},{""id"":""2:card:s10"",""kind"":""card"",""label"":""s10"",""card"":""s10""},{""id"":""2:card:sq"",""kind"":""card"",""label"":""sq"",""card"":""sq""},{""id"":""2:card:s8"",""kind"":""card"",""label"":""s8"",""card"":""s8""},{""id"":""2:card:s7"",""kind"":""card"",""label"":""s7"",""card"":""s7""}]},""chat"":[],""turnDeadline"":1796587260000,""rankingEligible"":true,""unrankedReason"":null,""autoMoves"":[],""serverTime"":1796587200000}",
            // completed-first-trick
            @"{""code"":""M8P4H4G4W6QF"",""name"":""طاولة اختبار المفسر"",""gameType"":""baloot"",""visibility"":""public"",""locked"":false,""hostId"":""fixture-player-0"",""status"":""playing"",""seat"":0,""matchId"":""XUVWUQD8RPIJ"",""players"":[{""id"":""fixture-player-0"",""name"":""لاعب تجريبي 1"",""bot"":false,""seat"":0,""online"":true},{""id"":""fixture-player-1"",""name"":""لاعب تجريبي 2"",""bot"":false,""seat"":1,""online"":true},{""id"":""fixture-player-2"",""name"":""لاعب تجريبي 3"",""bot"":false,""seat"":2,""online"":true},{""id"":""fixture-player-3"",""name"":""لاعب تجريبي 4"",""bot"":false,""seat"":3,""online"":true}],""game"":{""version"":6,""phase"":""playing"",""score"":[0,0],""target"":152,""winner"":-1,""dealer"":3,""turn"":3,""handNumber"":1,""bidRound"":1,""upcard"":""d9"",""contract"":{""mode"":""sun"",""suit"":"""",""buyer"":0,""receiver"":0,""ashkal"":false,""multiplier"":1,""closed"":false,""doubler"":-1},""hand"":[""dq"",""d9"",""h10"",""s10"",""sq"",""s8"",""s7""],""counts"":[7,7,7,7],""bids"":[{""seat"":0,""text"":""صن""}],""trick"":[],""lastTrick"":{""cards"":[{""seat"":0,""card"":""dk"",""eika"":false},{""seat"":1,""card"":""c10"",""eika"":false},{""seat"":2,""card"":""d10"",""eika"":false},{""seat"":3,""card"":""da"",""eika"":false}],""winner"":3,""points"":35,""number"":1},""tricksDone"":1,""trickCounts"":[0,1],""declared"":[false,false,false,false],""meldWinner"":-1,""melds"":[[],[],[],[]],""balootAnnounced"":false,""balootSeat"":-1,""result"":null,""history"":[],""event"":{""seat"":3,""text"":"""",""type"":""card"",""id"":6},""log"":[{""seat"":-1,""text"":""توزيعة 1"",""type"":""deal"",""id"":1},{""seat"":0,""text"":""صن"",""type"":""bid"",""id"":2},{""seat"":0,""text"":""صن"",""type"":""contract"",""id"":2},{""seat"":0,""text"":"""",""type"":""card"",""id"":3},{""seat"":1,""text"":"""",""type"":""card"",""id"":4},{""seat"":2,""text"":"""",""type"":""card"",""id"":5},{""seat"":3,""text"":"""",""type"":""card"",""id"":6}],""actions"":[]},""chat"":[],""turnDeadline"":1796587260300,""rankingEligible"":true,""unrankedReason"":null,""autoMoves"":[],""serverTime"":1796587200400}",
            // round-end
            @"{""code"":""M8P4H4G4W6QF"",""name"":""طاولة اختبار المفسر"",""gameType"":""baloot"",""visibility"":""public"",""locked"":false,""hostId"":""fixture-player-0"",""status"":""playing"",""seat"":0,""matchId"":""XUVWUQD8RPIJ"",""players"":[{""id"":""fixture-player-0"",""name"":""لاعب تجريبي 1"",""bot"":false,""seat"":0,""online"":true},{""id"":""fixture-player-1"",""name"":""لاعب تجريبي 2"",""bot"":false,""seat"":1,""online"":true},{""id"":""fixture-player-2"",""name"":""لاعب تجريبي 3"",""bot"":false,""seat"":2,""online"":true},{""id"":""fixture-player-3"",""name"":""لاعب تجريبي 4"",""bot"":false,""seat"":3,""online"":true}],""game"":{""version"":34,""phase"":""roundEnd"",""score"":[0,26],""target"":152,""winner"":-1,""dealer"":3,""turn"":0,""handNumber"":1,""bidRound"":1,""upcard"":""d9"",""contract"":{""mode"":""sun"",""suit"":"""",""buyer"":0,""receiver"":0,""ashkal"":false,""multiplier"":1,""closed"":false,""doubler"":-1},""hand"":[],""counts"":[0,0,0,0],""bids"":[{""seat"":0,""text"":""صن""}],""trick"":[],""lastTrick"":{""cards"":[{""seat"":1,""card"":""sk"",""eika"":false},{""seat"":2,""card"":""sa"",""eika"":false},{""seat"":3,""card"":""s9"",""eika"":false},{""seat"":0,""card"":""s7"",""eika"":false}],""winner"":2,""points"":25,""number"":8},""tricksDone"":8,""trickCounts"":[2,6],""declared"":[false,false,false,false],""meldWinner"":-1,""melds"":[[],[],[],[]],""balootAnnounced"":false,""balootSeat"":-1,""result"":{""points"":[0,26],""raw"":[52,78],""meld"":[0,0],""bel"":[0,0],""reason"":""خسارة المشتري"",""wins"":1,""success"":false,""contract"":{""mode"":""sun"",""suit"":"""",""buyer"":0,""receiver"":0,""ashkal"":false,""multiplier"":1,""closed"":false,""doubler"":-1},""number"":1},""history"":[{""points"":[0,26],""raw"":[52,78],""meld"":[0,0],""bel"":[0,0],""reason"":""خسارة المشتري"",""wins"":1,""success"":false,""contract"":{""mode"":""sun"",""suit"":"""",""buyer"":0,""receiver"":0,""ashkal"":false,""multiplier"":1,""closed"":false,""doubler"":-1},""number"":1,""score"":[0,26]}],""event"":{""seat"":-1,""text"":""خسارة المشتري"",""type"":""score"",""id"":34},""log"":[{""seat"":-1,""text"":""توزيعة 1"",""type"":""deal"",""id"":1},{""seat"":0,""text"":""صن"",""type"":""bid"",""id"":2},{""seat"":0,""text"":""صن"",""type"":""contract"",""id"":2},{""seat"":0,""text"":"""",""type"":""card"",""id"":3},{""seat"":1,""text"":"""",""type"":""card"",""id"":4},{""seat"":2,""text"":"""",""type"":""card"",""id"":5},{""seat"":3,""text"":"""",""type"":""card"",""id"":6},{""seat"":3,""text"":"""",""type"":""card"",""id"":7},{""seat"":0,""text"":"""",""type"":""card"",""id"":8},{""seat"":1,""text"":"""",""type"":""card"",""id"":9},{""seat"":2,""text"":"""",""type"":""card"",""id"":10},{""seat"":3,""text"":"""",""type"":""card"",""id"":11},{""seat"":0,""text"":"""",""type"":""card"",""id"":12},{""seat"":1,""text"":"""",""type"":""card"",""id"":13},{""seat"":2,""text"":"""",""type"":""card"",""id"":14},{""seat"":1,""text"":"""",""type"":""card"",""id"":15},{""seat"":2,""text"":"""",""type"":""card"",""id"":16},{""seat"":3,""text"":"""",""type"":""card"",""id"":17},{""seat"":0,""text"":"""",""type"":""card"",""id"":18},{""seat"":1,""text"":"""",""type"":""card"",""id"":19},{""seat"":2,""text"":"""",""type"":""card"",""id"":20},{""seat"":3,""text"":"""",""type"":""card"",""id"":21},{""seat"":0,""text"":"""",""type"":""card"",""id"":22},{""seat"":2,""text"":"""",""type"":""card"",""id"":23},{""seat"":3,""text"":"""",""type"":""card"",""id"":24},{""seat"":0,""text"":"""",""type"":""card"",""id"":25},{""seat"":1,""text"":"""",""type"":""card"",""id"":26},{""seat"":1,""text"":"""",""type"":""card"",""id"":27},{""seat"":2,""text"":"""",""type"":""card"",""id"":28},{""seat"":3,""text"":"""",""type"":""card"",""id"":29},{""seat"":0,""text"":"""",""type"":""card"",""id"":30},{""seat"":1,""text"":"""",""type"":""card"",""id"":31},{""seat"":2,""text"":"""",""type"":""card"",""id"":32},{""seat"":3,""text"":"""",""type"":""card"",""id"":33},{""seat"":0,""text"":"""",""type"":""card"",""id"":34},{""seat"":-1,""text"":""خسارة المشتري"",""type"":""score"",""id"":34}],""actions"":[{""id"":""34:next"",""kind"":""next"",""label"":""التوزيعة التالية""}]},""chat"":[],""turnDeadline"":1796587263100,""rankingEligible"":true,""unrankedReason"":null,""autoMoves"":[],""serverTime"":1796587203200}",
        };

        private static OnlineRoomView Fixture(int version)
        {
            return new OnlineRoomView {
                code = "FIXTURE123", name = "Test room", gameType = "baloot", status = "playing", matchId = "test-match-1",
                seat = 0, players = new[] {
                    new OnlinePlayerView { id = "p0", name = "Player 0", seat = 0, online = true },
                    new OnlinePlayerView { id = "p1", name = "Player 1", seat = 1, online = true },
                    new OnlinePlayerView { id = "p2", name = "Player 2", seat = 2, online = true },
                    new OnlinePlayerView { id = "p3", name = "Player 3", seat = 3, online = true } },
                game = new OnlineGameView {
                    version = version, phase = "playing", target = 152, winner = -1, dealer = 3, turn = 0,
                    handNumber = 1, hand = new[] { "c7" }, counts = new[] { 1, 1, 1, 1 },
                    score = new[] { 0f, 0f }, trick = new OnlineTrickCard[0],
                    actions = new[] { new OnlineActionView { id = version + ":card:c7", kind = "card", card = "c7", label = "c7" } }
                }
            };
        }
        private static bool Valid(OnlineRoomView view) => (bool)Call(null, "ValidOnlineRoom", view);
        private static OnlineRoomView Decode(string json) => (OnlineRoomView)Call(null, "DecodeOnlineRoom", json);
        private static void RequireDecodeRejected(string json, string message)
        {
            try { Decode(json); }
            catch (ArgumentException) { return; }
            throw new Exception(message);
        }
        private static object Call(object target, string method, params object[] args)
        {
            try { return typeof(KammelnaGame).GetMethod(method, Methods).Invoke(target, args); }
            catch (TargetInvocationException error) { throw error.InnerException ?? error; }
        }
        private static object Get(object target, string field) => typeof(KammelnaGame).GetField(field, Fields).GetValue(target);
        private static void Set(object target, string field, object value) => typeof(KammelnaGame).GetField(field, Fields).SetValue(target, value);
        private static void Restore(string key, bool existed, string value)
        { if (existed) PlayerPrefs.SetString(key, value); else PlayerPrefs.DeleteKey(key); }
        private static void Require(bool condition, string detail) { if (!condition) throw new Exception(detail); }
        private static void Run(string name, Action check)
        {
            try { check(); Results.Add("PASS " + name); }
            catch (Exception ex) { _failures++; Results.Add("FAIL " + name + ": " + (ex.InnerException ?? ex).Message); }
        }
    }
}
