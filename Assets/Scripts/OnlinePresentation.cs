using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.UI;

namespace Kammelna
{
    // These DTOs intentionally contain only the server's player-specific view.
    // There is no deck, other player's hand, RNG, authority state or scoring code.
    [Serializable] public sealed class OnlineRoomView
    {
        public string code, name, gameType, status, matchId;
        public int seat;
        public long turnDeadline, serverTime;
        public OnlinePlayerView[] players;
        public OnlineGameView game;
    }
    [Serializable] public sealed class OnlinePlayerView
    {
        public string id, name;
        public int seat;
        public bool bot, online;
    }
    [Serializable] public sealed class OnlineGameView
    {
        public int version, target, winner, dealer, turn, handNumber, bidRound, tricksDone;
        public string phase, upcard;
        public string[] hand;
        public int[] counts, trickCounts;
        public float[] score;
        public OnlineBidView[] bids;
        public OnlineTrickCard[] trick;
        public OnlineLastTrick lastTrick;
        public OnlineContract contract;
        public OnlineActionView[] actions;
        public OnlineRoundResult result;
        public OnlineEventView @event;
    }
    [Serializable] public sealed class OnlineBidView { public int seat; public string text; }
    [Serializable] public sealed class OnlineTrickCard { public int seat; public string card; public bool eika; }
    [Serializable] public sealed class OnlineLastTrick
    {
        public OnlineTrickCard[] cards;
        public int winner, number, points;
    }
    [Serializable] public sealed class OnlineContract
    {
        public string mode, suit;
        public int buyer, receiver, multiplier, doubler;
        public bool ashkal, closed;
    }
    [Serializable] public sealed class OnlineActionView { public string id, kind, label, card, suit; }
    [Serializable] public sealed class OnlineRoundResult
    {
        public float[] points, raw, meld, bel;
        public string reason;
        public int wins, number;
        public bool success;
    }
    [Serializable] public sealed class OnlineEventView { public int seat, id; public string text, type; }

    public sealed partial class KammelnaGame
    {
        private const string WallpaperKey = "kammelna.wallpaper.v1";
        private static readonly string[] WallpaperIds = { "classic", "majlis", "bait-shaar", "garden", "abha" };
        private static readonly Vector2 Center = new Vector2(0.5f, 0.5f);
        private Image _tableBackground;
        private bool _onlineActive, _onlinePending;
        private OnlineRoomView _onlineRoom;
        private int _lastOnlineClockSecond = -1;
        private long _onlineClockServerTime;
        private double _onlineClockReceivedAt;
        private bool _onlineClockUsesServerTime;
        private string _onlineError = "", _onlineIdentity = "";
        private Text _onlineClockLabel;

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] private static extern void KammelnaNativeReady();
        [DllImport("__Internal")] private static extern int KammelnaSendAction(string actionId);
        [DllImport("__Internal")] private static extern void KammelnaOpenLobby();
        [DllImport("__Internal")] private static extern void KammelnaOpenChat();
        [DllImport("__Internal")] private static extern void KammelnaOnlineStateApplied(string roomCode, string matchId, int version);
        [DllImport("__Internal")] private static extern void KammelnaOnlineViewRejected(string message);
#endif

        private void NotifyNativeReady()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            KammelnaNativeReady();
#endif
        }

        /// <summary>SendMessage entrypoint. Accepts the redacted room object, not a full game save.</summary>
        [UnityEngine.Scripting.Preserve]
        public void ApplyOnlineState(string json)
        {
            OnlineRoomView room;
            try
            {
                room = DecodeOnlineRoom(json);
            }
            catch (Exception ex)
            {
                Debug.LogWarning("Kammelna online view rejected: " + ex.Message);
                OnlineActionFinished("تعذر عرض الطاولة. أعد المحاولة من الغرفة.");
#if UNITY_WEBGL && !UNITY_EDITOR
                KammelnaOnlineViewRejected("تعذر عرض الطاولة. أعد المحاولة من الغرفة.");
#endif
                return;
            }

            bool entering = !_onlineActive || _onlineRoom == null ||
                _onlineRoom.code != room.code || _onlineRoom.matchId != room.matchId ||
                _onlineRoom.seat != room.seat;
            OnlineGameView previous = entering ? null : _onlineRoom.game;
            if (!entering && previous != null && room.game != null && room.game.version < previous.version)
            {
                // Preserve the current table, but settle a browser entry request explicitly.
#if UNITY_WEBGL && !UNITY_EDITOR
                KammelnaOnlineViewRejected("وصل تحديث قديم للطاولة. جارٍ انتظار الحالة الحالية.");
#endif
                return;
            }

            string identity = PlayerIdentity(room);
            bool changed = entering || _dynamic == null || identity != _onlineIdentity ||
                (previous == null) != (room.game == null) ||
                (previous != null && room.game != null && previous.version != room.game.version);
            if (entering)
            {
                SaveGame(); // Save only the prior offline table, before entering online mode.
                StopBots();
                _engine = null;
                _onlinePending = false;
                _onlineError = "";
            }
            // A newer poll can represent another player's move or a timeout.
            // Only OnlineActionFinished acknowledges this browser's pending request.
            CaptureOnlineClock(room.serverTime, entering);
            _onlineActive = true;
            _onlineRoom = room;
            _onlineIdentity = identity;
            _busy = false;
            if (entering || _dynamic == null)
            {
                ResetView();
                _tableRoot();
            }
            if (changed)
            {
                OnlineSounds(previous, room.game);
                RefreshOnlineTable();
            }
            UpdateOnlineClock();
#if UNITY_WEBGL && !UNITY_EDITOR
            KammelnaOnlineStateApplied(room.code, room.matchId ?? "", room.game == null ? -1 : room.game.version);
#endif
        }

        /// <summary>The browser calls this after an action succeeds or fails; polling alone is not an ack.</summary>
        [UnityEngine.Scripting.Preserve]
        public void OnlineActionFinished(string error)
        {
            _onlinePending = false;
            _onlineError = string.IsNullOrEmpty(error) ? "" : error.Substring(0, Math.Min(180, error.Length));
            if (_onlineActive) RefreshOnlineTable();
        }

        /// <summary>Leaves the native online view only. Room membership remains server-controlled.</summary>
        [UnityEngine.Scripting.Preserve]
        public void LeaveOnlineGame()
        {
            if (!_onlineActive) return;
            StopBots();
            _onlineActive = false;
            _onlineRoom = null;
            _onlinePending = false;
            _onlineIdentity = "";
            _onlineError = "";
            _onlineClockServerTime = 0;
            _onlineClockUsesServerTime = false;
            _engine = null;
            ShowMenu();
        }

        /// <summary>Applies a known original wallpaper to both offline and online native tables.</summary>
        [UnityEngine.Scripting.Preserve]
        public void SetWallpaper(string id)
        {
            if (Array.IndexOf(WallpaperIds, id) < 0)
            {
                Debug.LogWarning("Kammelna wallpaper rejected: unknown id.");
                return;
            }
            Sprite sprite = Art("Art/Wallpapers/" + id);
            if (sprite == null)
            {
                Debug.LogWarning("Kammelna wallpaper is missing from this player.");
                return;
            }
            try { PlayerPrefs.SetString(WallpaperKey, id); PlayerPrefs.Save(); }
            catch (Exception ex) { Debug.LogWarning("Kammelna wallpaper preference: " + ex.Message); }
            if (_tableBackground != null) _tableBackground.sprite = sprite;
        }

        private Sprite WallpaperSprite()
        {
            string id = PlayerPrefs.GetString(WallpaperKey, "classic");
            if (Array.IndexOf(WallpaperIds, id) < 0) id = "classic";
            return Art("Art/Wallpapers/" + id) ?? Art("Art/game-bg");
        }

        private static OnlineRoomView DecodeOnlineRoom(string json)
        {
            if (string.IsNullOrEmpty(json) || json.Length > 131072)
                throw new ArgumentException("Room view is empty or too large.");
            OnlineRoomView room = JsonUtility.FromJson<OnlineRoomView>(json);
            NormalizeAbsentOnlineObjects(room);
            if (!ValidOnlineRoom(room))
                throw new ArgumentException("Unsupported room view: " + OnlineViewShape(room));
            return room;
        }

        // JsonUtility uses Unity's inline serializer: null custom-class fields
        // can become objects containing only type defaults. Restore only exact
        // absent-value shapes; partially populated/malformed objects still fail
        // validation. SerializeReference is intentionally not used because the
        // server sends ordinary JSON, not Unity's managed-reference schema.
        private static void NormalizeAbsentOnlineObjects(OnlineRoomView room)
        {
            OnlineGameView g = room == null ? null : room.game;
            if (g == null) return;
            OnlineLastTrick t = g.lastTrick;
            if (t != null && g.tricksDone == 0 && t.number == 0 && t.winner == 0 && t.points == 0 && EmptyOnlineArray(t.cards))
                g.lastTrick = null;
            OnlineContract c = g.contract;
            if (c != null && string.IsNullOrEmpty(c.mode) && string.IsNullOrEmpty(c.suit) &&
                c.buyer == 0 && c.receiver == 0 && c.multiplier == 0 && c.doubler == 0 && !c.ashkal && !c.closed)
                g.contract = null;
            OnlineRoundResult r = g.result;
            if (r != null && r.number == 0 && r.wins == 0 && !r.success && string.IsNullOrEmpty(r.reason) &&
                EmptyOnlineArray(r.points) && EmptyOnlineArray(r.raw) && EmptyOnlineArray(r.meld) && EmptyOnlineArray(r.bel))
                g.result = null;
            OnlineEventView e = g.@event;
            if (e != null && e.id == 0 && e.seat == 0 && string.IsNullOrEmpty(e.text) && string.IsNullOrEmpty(e.type))
                g.@event = null;
            if (room.status == "waiting" && g.version == 0 && g.target == 0 && g.winner == 0 && g.dealer == 0 &&
                g.turn == 0 && g.handNumber == 0 && g.bidRound == 0 && g.tricksDone == 0 &&
                string.IsNullOrEmpty(g.phase) && string.IsNullOrEmpty(g.upcard) && EmptyOnlineArray(g.hand) &&
                EmptyOnlineArray(g.counts) && EmptyOnlineArray(g.trickCounts) && EmptyOnlineArray(g.score) &&
                EmptyOnlineArray(g.bids) && EmptyOnlineArray(g.trick) && EmptyOnlineArray(g.actions) &&
                g.lastTrick == null && g.contract == null && g.result == null && g.@event == null)
                room.game = null;
        }

        private static bool EmptyOnlineArray(Array value) => value == null || value.Length == 0;

        private static string OnlineViewShape(OnlineRoomView room)
        {
            if (room == null) return "room=null";
            OnlineGameView g = room.game;
            if (g == null) return "game=null; players=" + (room.players == null ? -1 : room.players.Length);
            return "phase=" + g.phase + "; version=" + g.version + "; seat=" + room.seat +
                "; hand=" + (g.hand == null ? -1 : g.hand.Length) +
                "; counts=" + (g.counts == null ? -1 : g.counts.Length) +
                "; actions=" + (g.actions == null ? -1 : g.actions.Length) +
                "; lastTrick=" + (g.lastTrick == null ? "null" : g.lastTrick.number + "/" +
                (g.lastTrick.cards == null ? -1 : g.lastTrick.cards.Length));
        }

        private static bool ValidOnlineRoom(OnlineRoomView room)
        {
            if (room == null || string.IsNullOrEmpty(room.code) || room.gameType != "baloot" ||
                room.seat < 0 || room.seat > 3 || room.players == null || room.players.Length > 4)
                return false;
            var occupied = new bool[4];
            foreach (OnlinePlayerView player in room.players)
            {
                if (player == null || player.seat < 0 || player.seat > 3 || occupied[player.seat]) return false;
                occupied[player.seat] = true;
            }
            if (!occupied[room.seat]) return false;
            OnlineGameView g = room.game;
            if (g == null) return true;
            if (room.players.Length != 4 || g.version < 0 || g.turn < 0 || g.turn > 3 ||
                g.winner < -1 || g.winner > 1 || g.hand == null || g.hand.Length > 8 ||
                g.counts == null || g.counts.Length != 4 || g.score == null || g.score.Length != 2 ||
                g.actions == null || g.actions.Length > 32 || g.trick == null || g.trick.Length > 4)
                return false;
            if (g.phase != "bidding" && g.phase != "challenge" && g.phase != "playing" && g.phase != "roundEnd")
                return false;
            var ownCards = new HashSet<string>(StringComparer.Ordinal);
            foreach (string card in g.hand) if (!IsServerCard(card) || !ownCards.Add(card)) return false;
            foreach (int count in g.counts) if (count < 0 || count > 8) return false;
            foreach (float score in g.score)
                if (float.IsNaN(score) || float.IsInfinity(score) || score < 0f) return false;
            if (g.counts[room.seat] != g.hand.Length || (g.actions.Length > 0 && g.turn != room.seat)) return false;
            var visibleCards = new HashSet<string>(ownCards, StringComparer.Ordinal);
            var trickSeats = new bool[4];
            foreach (OnlineTrickCard card in g.trick)
            {
                if (card == null || card.seat < 0 || card.seat > 3 || trickSeats[card.seat] ||
                    !IsServerCard(card.card) || !visibleCards.Add(card.card)) return false;
                trickSeats[card.seat] = true;
            }
            if (g.bids != null)
                foreach (OnlineBidView bid in g.bids)
                    if (bid == null || bid.seat < 0 || bid.seat > 3) return false;
            if (g.lastTrick != null)
            {
                if (g.lastTrick.cards == null || g.lastTrick.cards.Length != 4 ||
                    g.lastTrick.winner < 0 || g.lastTrick.winner > 3) return false;
                var previousCards = new HashSet<string>(StringComparer.Ordinal);
                var previousSeats = new bool[4];
                foreach (OnlineTrickCard card in g.lastTrick.cards)
                {
                    if (card == null || card.seat < 0 || card.seat > 3 || previousSeats[card.seat] ||
                        !IsServerCard(card.card) || !previousCards.Add(card.card)) return false;
                    previousSeats[card.seat] = true;
                }
            }
            var actionIds = new HashSet<string>(StringComparer.Ordinal);
            foreach (OnlineActionView action in g.actions)
                if (action == null || string.IsNullOrEmpty(action.id) || action.id.Length > 100 ||
                    !actionIds.Add(action.id) || string.IsNullOrEmpty(action.kind) ||
                    ((action.kind == "card" || action.kind == "eika") && string.IsNullOrEmpty(action.card)) ||
                    (!string.IsNullOrEmpty(action.card) &&
                    (!IsServerCard(action.card) || !ownCards.Contains(action.card))))
                    return false;
            return true;
        }

        private static bool IsServerCard(string card)
        {
            if (string.IsNullOrEmpty(card) || card.Length < 2 || card.Length > 3 || "cdhs".IndexOf(card[0]) < 0)
                return false;
            string rank = card.Substring(1);
            return rank == "7" || rank == "8" || rank == "9" || rank == "10" ||
                rank == "j" || rank == "q" || rank == "k" || rank == "a";
        }

        private static string PlayerIdentity(OnlineRoomView room)
        {
            string result = room.status ?? "";
            foreach (OnlinePlayerView p in room.players)
                result += "|" + p.seat + ":" + p.id + ":" + p.name + ":" + p.online;
            return result;
        }

        private static int RelativeOnlineSeat(int seat, int ownSeat) => (seat - ownSeat + 4) & 3;

        private void NotifyOnlineHome()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            KammelnaOpenLobby();
#endif
        }

        // Native UI clicks notify the HTML lobby. External ReturnToMenu calls
        // retain their existing one-way behavior, avoiding a bridge callback loop.
        private void OpenTableMenu()
        {
            bool online = _onlineActive;
            ReturnToMenu();
            if (!online) NotifyOnlineHome();
        }

        private void OpenOnlineChat()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            KammelnaOpenChat();
#endif
        }

        private void SendOnlineAction(string actionId)
        {
            if (!_onlineActive || _onlinePending || _onlineRoom == null || _onlineRoom.game == null) return;
            bool allowed = false;
            foreach (OnlineActionView action in _onlineRoom.game.actions)
                if (action.id == actionId) { allowed = true; break; }
            if (!allowed) return;
            _onlinePending = true;
            _onlineError = "";
            RefreshOnlineTable();
#if UNITY_WEBGL && !UNITY_EDITOR
            if (KammelnaSendAction(actionId) == 0)
                OnlineActionFinished("تعذر الاتصال بالغرفة. افتح القائمة وأعد المحاولة.");
#else
            Debug.Log("KAMMELNA_ONLINE_ACTION " + actionId);
            OnlineActionFinished("الحركات المتصلة متاحة من صفحة اللعبة في المتصفح.");
#endif
        }

        private void RefreshOnlineTable()
        {
            if (!_onlineActive || _onlineRoom == null || _dynamic == null) return;
            Clear(_dynamic);
            _seatRings = new Image[4];
            _onlineClockLabel = null;
            _lastOnlineClockSecond = -1;
            OnlineGameView g = _onlineRoom.game;
            int team = _onlineRoom.seat & 1;
            BuildTableHeader(g == null ? 0 : g.score[team], g == null ? 0 : g.score[1 - team],
                g == null ? 0 : g.handNumber, g == null ? 152 : g.target, OnlineContractLine(), true);
            BuildOnlineSeats();
            if (g == null)
            {
                UiKit.Label(_dynamic, "Waiting for players", "بانتظار اكتمال اللاعبين في الغرفة", 38,
                    UiKit.Cream, TextAnchor.MiddleCenter, Center, Center, Vector2.zero,
                    new Vector2(850f, 100f), UiKit.DisplayFont);
                return;
            }
            BuildOnlineTrick();
            BuildOnlineHand();
            if (g.phase == "roundEnd") BuildOnlineResult();
            else BuildOnlineActions();
            if (!string.IsNullOrEmpty(_onlineError))
                UiKit.Label(_dynamic, "Online error", _onlineError, 25, new Color(1f, 0.82f, 0.65f),
                    TextAnchor.MiddleCenter, Center, Center, new Vector2(0f, -590f),
                    new Vector2(970f, 60f), UiKit.BodyFont);
        }

        private string OnlineContractLine()
        {
            OnlineGameView g = _onlineRoom.game;
            if (g == null) return _onlineRoom.name;
            if (g.contract == null) return g.bidRound == 1 ? "المزاد · الأول" : "المزاد · الثاني";
            string line = g.contract.mode == "sun" ? (g.contract.ashkal ? "أشكل · صن" : "صن") :
                "حكم · " + ServerSuitName(g.contract.suit);
            if (g.contract.multiplier > 1) line += " × " + g.contract.multiplier;
            if (g.contract.closed) line += " · مقفل";
            return line;
        }

        private void BuildOnlineSeats()
        {
            Vector2[] positions = { new Vector2(-412f, -882f), new Vector2(410f, 35f),
                new Vector2(0f, 480f), new Vector2(-410f, 35f) };
            for (int seat = 0; seat < 4; seat++)
            {
                int relative = RelativeOnlineSeat(seat, _onlineRoom.seat);
                bool self = relative == 0;
                OnlinePlayerView player = null;
                foreach (OnlinePlayerView candidate in _onlineRoom.players)
                    if (candidate.seat == seat) { player = candidate; break; }
                float size = self ? 78f : 152f;
                RectTransform group = UiKit.NewRect(_dynamic, "Online Seat " + seat);
                UiKit.Place(group, Center, Center, positions[relative], new Vector2(size, size));
                if (!self && _onlineRoom.game != null && _onlineRoom.game.counts[seat] > 0)
                    for (int backIndex = 0; backIndex < 3; backIndex++)
                    {
                        Image back = UiKit.Card(group, "Hidden cards " + backIndex, CardBack(), Center, Center,
                            new Vector2((backIndex - 1) * 18f, -64f), new Vector2(48f, 70f));
                        back.rectTransform.localRotation = Quaternion.Euler(0f, 0f, (backIndex - 1) * 11f);
                    }
                Image holder = UiKit.Image(group, "Avatar Holder", Art("Art/Table/avatar-holder"), Color.white);
                UiKit.Stretch(holder.rectTransform);
                holder.gameObject.AddComponent<Mask>().showMaskGraphic = true;
                Image avatar = UiKit.Card(holder.transform, "Avatar", Art("Art/avatar" + (seat % 3 + 1)), Center, Center,
                    Vector2.zero, new Vector2(size - 14f, size - 14f));
                avatar.raycastTarget = false;
                Image ring = UiKit.Image(group, "Turn Ring", Art("Art/Table/turn-ring") ?? UiKit.Ring(), Color.white);
                UiKit.Place(ring.rectTransform, Center, Center, Vector2.zero, new Vector2(size + 18f, size + 18f));
                _seatRings[seat] = ring;
                string name = player == null ? "مقعد شاغر" : player.name;
                if (player != null && player.bot) name += " · آلي";
                Vector2 namePos = self ? new Vector2(200f, 0f) : new Vector2(0f, -111f);
                Image plate = UiKit.ArtPanel(group, "Nameplate", Art("Art/Table/nameplate"), Center, Center,
                    namePos, new Vector2(275f, 56f));
                UiKit.Label(plate.transform, "Name", name, 27, UiKit.Cream, TextAnchor.MiddleCenter,
                    Center, Center, Vector2.zero, new Vector2(260f, 48f), UiKit.BodyFont);
                if (player != null && player.online)
                {
                    Image dot = UiKit.Card(group, "Online", Art("Art/Table/online-dot"), Center, Center,
                        new Vector2(size * 0.35f, -size * 0.35f), new Vector2(24f, 24f));
                    dot.raycastTarget = false;
                }
                OnlineGameView g = _onlineRoom.game;
                if (g == null) continue;
                if (!self)
                {
                    Image count = UiKit.ArtPanel(group, "Cards Count", Art("Art/Table/counter"), Center, Center,
                        new Vector2(65f, -59f), new Vector2(54f, 48f));
                    UiKit.Label(count.transform, "Count", g.counts[seat].ToString(), 24, UiKit.Ink,
                        TextAnchor.MiddleCenter, Center, Center, Vector2.zero, new Vector2(48f, 40f), UiKit.BodyFont, false);
                }
                if (g.dealer == seat)
                    UiKit.Card(group, "Dealer", Art("Art/Table/dealer"), Center, Center,
                        new Vector2(-size * 0.48f, -size * 0.32f), new Vector2(38f, 38f));
                string speech = "";
                if ((g.phase == "bidding" || g.phase == "challenge") && g.bids != null)
                    foreach (OnlineBidView bid in g.bids) if (bid.seat == seat) speech = bid.text;
                if (g.@event != null && g.@event.seat == seat && g.@event.type != "card" &&
                    !string.IsNullOrEmpty(g.@event.text)) speech = g.@event.text;
                if (!self && !string.IsNullOrEmpty(speech))
                {
                    Image bubble = UiKit.ArtPanel(group, "Announcement", Art("Art/Table/bubble"), Center, Center,
                        new Vector2(0f, 132f), new Vector2(260f, 62f));
                    UiKit.Label(bubble.transform, "Text", speech, 27, UiKit.Cream, TextAnchor.MiddleCenter,
                        Center, Center, Vector2.zero, new Vector2(245f, 54f), UiKit.BodyFont);
                }
            }
        }

        private void BuildOnlineTrick()
        {
            OnlineGameView g = _onlineRoom.game;
            if ((g.phase == "bidding" || g.phase == "challenge") && IsServerCard(g.upcard))
            {
                UiKit.Card(_dynamic, "Upcard", ServerCardSprite(g.upcard), Center, Center,
                    new Vector2(0f, 160f), new Vector2(132f, 194f));
                UiKit.Label(_dynamic, "Upcard Label", "ورقة الأرض", 26, UiKit.Cream, TextAnchor.MiddleCenter,
                    Center, Center, new Vector2(0f, 290f), new Vector2(280f, 44f), UiKit.BodyFont);
                return;
            }
            bool previous = g.trick.Length == 0 && g.lastTrick != null && g.lastTrick.cards != null;
            OnlineTrickCard[] cards = previous ? g.lastTrick.cards : g.trick;
            Vector2[] slots = { new Vector2(0f, -252f), new Vector2(205f, -78f),
                new Vector2(0f, 92f), new Vector2(-205f, -78f) };
            foreach (OnlineTrickCard card in cards)
            {
                if (card == null || card.seat < 0 || card.seat > 3 || !IsServerCard(card.card)) continue;
                int relative = RelativeOnlineSeat(card.seat, _onlineRoom.seat);
                Image face = UiKit.Card(_dynamic, "Played " + card.card, ServerCardSprite(card.card), Center, Center,
                    slots[relative], new Vector2(132f, 194f));
                if (previous) face.color = new Color(1f, 1f, 1f, 0.66f);
                if (card.eika)
                    UiKit.Label(face.transform, "Eika", "إيكة", 25, UiKit.Gold, TextAnchor.MiddleCenter,
                        new Vector2(0.5f, 0f), new Vector2(0.5f, 1f), new Vector2(0f, -10f),
                        new Vector2(180f, 40f), UiKit.BodyFont);
            }
            if (previous)
            {
                string text = "الأكلة السابقة · " + ((g.lastTrick.winner & 1) == (_onlineRoom.seat & 1) ? "لنا" : "لهم");
                UiKit.Label(_dynamic, "Previous Trick", text, 25, UiKit.Cream, TextAnchor.MiddleCenter,
                    Center, Center, new Vector2(0f, 275f), new Vector2(640f, 44f), UiKit.BodyFont);
            }
        }

        private void BuildOnlineHand()
        {
            OnlineGameView g = _onlineRoom.game;
            Image tray = TablePanel(_dynamic, "Hand Tray", new Vector2(0.5f, 0f), new Vector2(0.5f, 0f),
                new Vector2(0f, 80f), new Vector2(1010f, 268f), Color.white, 30, false, false);
            tray.rectTransform.SetAsFirstSibling();
            int n = g.hand.Length;
            float step = n < 2 ? 0f : Mathf.Min(116f, (930f - 132f) / (n - 1));
            float start = -step * (n - 1) * 0.5f;
            for (int i = 0; i < n; i++)
            {
                string card = g.hand[i];
                OnlineActionView allowed = null;
                foreach (OnlineActionView action in g.actions)
                    if (action.kind == "card" && action.card == card) { allowed = action; break; }
                bool legal = allowed != null && !_onlinePending;
                RectTransform holder = UiKit.NewRect(_dynamic, "Own Card " + i);
                UiKit.Place(holder, Center, Center, new Vector2(start + step * i, -720f + (legal ? 26f : 0f)),
                    new Vector2(132f, 194f));
                holder.localRotation = Quaternion.Euler(0f, 0f, (i - (n - 1) * 0.5f) * 1.05f);
                if (legal)
                {
                    Image glow = UiKit.FullImage(holder, "Playable", Art("Art/cards/glow"), UiKit.Gold, true);
                    glow.rectTransform.offsetMin = new Vector2(-16f, -20f);
                    glow.rectTransform.offsetMax = new Vector2(16f, 20f);
                }
                Image face = UiKit.FullImage(holder, "Face", ServerCardSprite(card), Color.white, true);
                if (g.phase == "playing" && !legal) face.color = new Color(0.70f, 0.70f, 0.70f, 1f);
                if (!legal) continue;
                face.raycastTarget = true;
                Button button = face.gameObject.AddComponent<Button>();
                button.targetGraphic = face;
                button.navigation = new Navigation { mode = Navigation.Mode.None };
                string id = allowed.id;
                button.onClick.AddListener(() => { UiKit.AnyButtonClicked?.Invoke(); SendOnlineAction(id); });
                face.gameObject.AddComponent<PressFx>();
            }
            string hint = _onlinePending ? "جارٍ إرسال الحركة…" :
                g.turn == _onlineRoom.seat ? "دورك" : "بانتظار اللاعب";
            _onlineClockLabel = UiKit.Label(_dynamic, "Turn Clock", hint, 25, UiKit.Cream, TextAnchor.MiddleCenter,
                new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-40f, 46f),
                new Vector2(520f, 45f), UiKit.BodyFont, false);
        }

        private void BuildOnlineActions()
        {
            OnlineGameView g = _onlineRoom.game;
            var actions = new List<OnlineActionView>();
            foreach (OnlineActionView action in g.actions) if (action.kind != "card") actions.Add(action);
            if (actions.Count == 0) return;
            int columns = Math.Min(3, actions.Count), rows = (actions.Count + columns - 1) / columns;
            float height = 64f + rows * 86f;
            Image panel = TablePanel(_dynamic, "Bid Panel", Center, Center, new Vector2(0f, -422f),
                new Vector2(970f, height), Color.white);
            string title = _onlinePending ? "جارٍ إرسال الحركة…" : g.phase == "challenge" ? "اختيارك" : "دورك";
            UiKit.Label(panel.transform, "Title", title, 30, UiKit.Cream, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -8f),
                new Vector2(860f, 44f), UiKit.DisplayFont);
            float width = Mathf.Min(280f, 880f / columns);
            for (int i = 0; i < actions.Count; i++)
            {
                OnlineActionView action = actions[i];
                float x = (i % columns - (columns - 1) * 0.5f) * (width + 12f);
                float y = -57f - (i / columns) * 86f;
                string label = action.label ?? action.kind;
                if (action.kind == "eika") label += " " + ServerCardLabel(action.card);
                int suit = ServerSuitIndex(action.suit);
                if (suit >= 0)
                    label = label.Replace("♣", "").Replace("♦", "").Replace("♥", "").Replace("♠", "").Trim();
                Button button = TableButton(panel.transform, "Action " + action.id, label,
                    new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(x, y), new Vector2(width, 76f),
                    Color.white, UiKit.Ink, 30, () => SendOnlineAction(action.id), false, 20, UiKit.DisplayFont);
                button.interactable = !_onlinePending;
                if (suit >= 0)
                {
                    UiKit.Card(button.transform, "Suit", UiKit.SuitIcon(suit), Center, Center,
                        new Vector2(-width * 0.31f, 0f), new Vector2(38f, 38f));
                    Text caption = button.transform.Find("Label").GetComponent<Text>();
                    caption.rectTransform.anchoredPosition = new Vector2(22f, 0f);
                    caption.rectTransform.sizeDelta = new Vector2(width - 84f, 68f);
                    UiKit.SetLabel(caption, label);
                }
            }
        }

        private void BuildOnlineResult()
        {
            OnlineGameView g = _onlineRoom.game;
            int team = _onlineRoom.seat & 1;
            bool won = g.winner >= 0 ? g.winner == team : g.result != null && g.result.wins == team;
            Image dim = UiKit.FullImage(_dynamic, "Round Result Dim", null, new Color(0f, 0f, 0f, 0.65f));
            dim.raycastTarget = true;
            Image panel = TablePanel(_dynamic, "Result Panel", Center, Center, Vector2.zero,
                new Vector2(930f, 1010f), Color.white);
            UiKit.Label(panel.transform, "Title", g.winner >= 0 ? (won ? "فاز فريقك!" : "فاز الخصوم") : "نتيجة التوزيعة",
                52, UiKit.Cream, TextAnchor.MiddleCenter, Center, Center, new Vector2(0f, 390f),
                new Vector2(840f, 90f), UiKit.DisplayFont);
            UiKit.Label(panel.transform, "Reason", g.result == null ? "" : g.result.reason, 32, UiKit.Gold,
                TextAnchor.MiddleCenter, Center, Center, new Vector2(0f, 270f), new Vector2(810f, 74f), UiKit.BodyFont);
            for (int i = 0; i < 2; i++)
            {
                float x = i == 0 ? 205f : -205f;
                UiKit.Label(panel.transform, "Team " + i, i == 0 ? "لنا" : "لهم", 38, UiKit.Cream,
                    TextAnchor.MiddleCenter, Center, Center, new Vector2(x, 160f), new Vector2(340f, 70f), UiKit.BodyFont);
                UiKit.Label(panel.transform, "Score " + i, ScoreText(g.score[i == 0 ? team : 1 - team]),
                    64, UiKit.Cream, TextAnchor.MiddleCenter, Center, Center, new Vector2(x, 55f),
                    new Vector2(340f, 100f), UiKit.DisplayFont);
            }
            if (g.result != null && g.result.points != null && g.result.points.Length == 2)
                UiKit.Label(panel.transform, "Round Points", "نقاط التوزيعة: " + ScoreText(g.result.points[team]) +
                    " — " + ScoreText(g.result.points[1 - team]), 30, UiKit.Cream, TextAnchor.MiddleCenter,
                    Center, Center, new Vector2(0f, -70f), new Vector2(820f, 70f), UiKit.BodyFont);
            OnlineActionView next = null;
            foreach (OnlineActionView action in g.actions) if (action.kind == "next") { next = action; break; }
            if (next != null)
            {
                string id = next.id;
                Button button = TableButton(panel.transform, "Continue", next.label, Center, Center,
                    new Vector2(0f, -220f), new Vector2(620f, 100f), Color.white, UiKit.Cream, 36,
                    () => SendOnlineAction(id), false, 20, UiKit.DisplayFont);
                button.interactable = !_onlinePending;
            }
            else if (g.winner < 0)
                UiKit.Label(panel.transform, "Waiting", "بانتظار التوزيعة التالية", 30, UiKit.Cream,
                    TextAnchor.MiddleCenter, Center, Center, new Vector2(0f, -210f), new Vector2(760f, 70f), UiKit.BodyFont);
            TableButton(panel.transform, "Back to room", "الغرفة", Center, Center,
                new Vector2(0f, -360f), new Vector2(420f, 86f), Color.white, UiKit.Ink, 32,
                ReturnToMenu, false, 20, UiKit.BodyFont);
        }

        private void UpdateOnlineClock()
        {
            if (!_onlineActive || _onlineRoom == null || _onlineRoom.game == null || _onlineClockLabel == null) return;
            int seconds = OnlineSecondsRemaining(_onlineRoom.turnDeadline, _onlineClockServerTime,
                _onlineClockReceivedAt, Time.realtimeSinceStartupAsDouble);
            if (seconds == _lastOnlineClockSecond) return;
            _lastOnlineClockSecond = seconds;
            string text = _onlinePending ? "جارٍ إرسال الحركة…" :
                _onlineRoom.game.turn == _onlineRoom.seat ? "دورك" : "بانتظار اللاعب";
            if (_onlineRoom.turnDeadline > 0 && _onlineRoom.game.winner < 0) text += " · " + seconds + " ث";
            UiKit.SetLabel(_onlineClockLabel, text);
        }

        private void CaptureOnlineClock(long serverTime, bool entering)
        {
            if (!entering && _onlineClockServerTime > 0 &&
                (serverTime <= 0 || (_onlineClockUsesServerTime && serverTime <= _onlineClockServerTime))) return;
            // New browser clients supply the service timestamp. The fallback
            // retains compatibility with old clients without using device time
            // again after the countdown has started.
            _onlineClockServerTime = serverTime > 0 ? serverTime : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            _onlineClockUsesServerTime = serverTime > 0;
            _onlineClockReceivedAt = Time.realtimeSinceStartupAsDouble;
            _lastOnlineClockSecond = -1;
        }

        private static int OnlineSecondsRemaining(long deadline, long serverTime, double receivedAt, double now)
        {
            double elapsed = Math.Max(0d, now - receivedAt);
            double remaining = ((double)deadline - serverTime) / 1000d - elapsed;
            return (int)Math.Ceiling(Math.Max(0d, Math.Min(999d, remaining)));
        }

        private void OnlineSounds(OnlineGameView previous, OnlineGameView current)
        {
            if (current == null) return;
            if (previous != null && previous.version != current.version && current.@event != null &&
                (current.@event.type == "card" || current.@event.type == "eika")) _sound.PlayCard();
            if (current.actions.Length > 0 && (previous == null || previous.turn != current.turn)) _sound.PlayTurn();
            if (current.phase == "roundEnd" && (previous == null || previous.phase != "roundEnd"))
            {
                bool win = current.result != null && current.result.wins == (_onlineRoom.seat & 1);
                if (current.winner >= 0) { if (current.winner == (_onlineRoom.seat & 1)) _sound.PlayWinGame(); else _sound.PlayLoseGame(); }
                else if (win) _sound.PlayWinRound(); else _sound.PlayLoseRound();
            }
        }

        private Sprite ServerCardSprite(string card) => IsServerCard(card) ? Art("Art/cards/" + card) : null;
        private static string ScoreText(float value) => value.ToString("0.#", CultureInfo.InvariantCulture);
        private static string ServerSuitName(string suit)
        {
            return BalootEngine.SuitNameAr(ServerSuitIndex(suit));
        }
        private static int ServerSuitIndex(string suit)
        {
            switch (suit) { case "s": return 0; case "h": return 1; case "c": return 2; case "d": return 3; default: return -1; }
        }
        private static string ServerCardLabel(string card)
        {
            return IsServerCard(card) ? card.Substring(1).ToUpperInvariant() + " " + ServerSuitName(card.Substring(0, 1)) : "";
        }

        private Image TablePanel(Transform parent, string name, Vector2 anchor, Vector2 pivot,
            Vector2 pos, Vector2 size, Color ignoredColor, int radius = 22, bool shadow = true, bool border = false)
        {
            string sprite = name == "Hand Tray" ? "tray" : name == "Result Panel" ? "result-panel" :
                name.StartsWith("Score Row", StringComparison.Ordinal) ? "score-row" : "panel";
            return UiKit.ArtPanel(parent, name, Art("Art/Table/" + sprite), anchor, pivot, pos, size);
        }
        private Button TableButton(Transform parent, string name, string label, Vector2 anchor, Vector2 pivot,
            Vector2 pos, Vector2 size, Color ignoredBackground, Color ignoredForeground, int fontSize,
            Action onClick, bool goldBorder = false, int radius = 22, Font font = null)
        {
            bool confirm = name == "Continue" || name == "Again";
            return UiKit.ArtButton(parent, name, label, Art("Art/Table/" + (confirm ? "button-confirm" : "button")),
                anchor, pivot, pos, size, confirm ? UiKit.Cream : new Color(0.13f, 0.13f, 0.13f), fontSize, onClick, font);
        }
        private void BuildTableHeader(float ours, float theirs, int round, int target, string contract, bool online)
        {
            Image bar = UiKit.ArtPanel(_dynamic, "Original Topbar", Art("Art/Table/topbar"),
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), Vector2.zero, new Vector2(1080f, 236f));
            TableIconButton(bar.transform, "Menu", "القائمة", "icon-home", new Vector2(0f, 1f),
                new Vector2(28f, -28f), OpenTableMenu);
            TableIconButton(bar.transform, "Sound", _sound.Enabled ? "الصوت" : "صامت", "icon-sound",
                new Vector2(1f, 1f), new Vector2(-28f, -28f), ToggleSound);
            if (online) TableIconButton(bar.transform, "Room Chat", "الدردشة", "icon-chat",
                new Vector2(0f, 1f), new Vector2(156f, -28f), OpenOnlineChat);
            Image scores = UiKit.Card(bar.transform, "Original Scoreboard", Art("Art/Table/score"),
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), Vector2.zero, new Vector2(396f, 225f));
            scores.preserveAspect = true;
            scores.type = Image.Type.Simple; // The original Score prefab uses Simple, despite its stored border.
            for (int i = 0; i < 2; i++)
            {
                float x = i == 0 ? 92f : -92f;
                UiKit.Label(scores.transform, "Team " + i, i == 0 ? "لنا" : "لهم", 27,
                    new Color(0.13f, 0.13f, 0.13f), TextAnchor.MiddleCenter,
                    new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(x, -26f),
                    new Vector2(160f, 45f), UiKit.BodyFont, false);
                UiKit.Label(scores.transform, "Points " + i, ScoreText(i == 0 ? ours : theirs), 43,
                    UiKit.Cream, TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                    new Vector2(x, -83f), new Vector2(155f, 72f), UiKit.DisplayFont);
            }
            UiKit.Label(bar.transform, "Round", "الهدف " + target + " · التوزيعة " + Math.Max(1, round),
                24, UiKit.Cream, TextAnchor.MiddleCenter, new Vector2(0.5f, 0f), new Vector2(0.5f, 0f),
                new Vector2(0f, 16f), new Vector2(660f, 40f), UiKit.BodyFont, false);
            UiKit.Label(_dynamic, "Contract", contract, 31, UiKit.Cream, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -250f),
                new Vector2(820f, 50f), UiKit.DisplayFont);
        }
        private void TableIconButton(Transform parent, string name, string label, string icon,
            Vector2 anchor, Vector2 pos, Action action)
        {
            Button button = UiKit.ArtButton(parent, name, "", Art("Art/Table/button"), anchor, anchor,
                pos, new Vector2(102f, 86f), UiKit.Ink, 1, action, UiKit.BodyFont);
            UiKit.Card(button.transform, "Icon", Art("Art/Table/" + icon), Center, Center,
                Vector2.zero, new Vector2(50f, 50f));
            UiKit.Label(button.transform, "Caption", label, 23, UiKit.Cream, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 1f), new Vector2(0f, -6f),
                new Vector2(150f, 38f), UiKit.BodyFont);
        }
    }
}
