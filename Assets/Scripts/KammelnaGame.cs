using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace Kammelna
{
    /// <summary>
    /// Runtime-built reconstruction of the Kammelna Baloot table for WebGL.
    ///
    /// This presentation layer, the Arabic shaping helper and the bot policies
    /// are new reconstruction code.  The artwork, fonts, sounds, card tables and
    /// several scoring routines were recovered from the supplied 3.10.1 XAPK.
    /// No server, account or purchase code is included or contacted.
    /// </summary>
    public sealed class KammelnaGame : MonoBehaviour
    {
        private const string SaveKey = "kammelna.save.v1";
        private const string AppVersion = "3.10.1 · إعادة بناء WebGL";

        private BalootEngine _engine;
        private SoundManager _sound;
        private RectTransform _stage;
        private RectTransform _content;
        private RectTransform _dynamic;
        private Text _soundButtonLabel;

        private readonly Dictionary<string, Sprite> _sprites = new Dictionary<string, Sprite>();
        private readonly Dictionary<string, Sprite> _cardSprites = new Dictionary<string, Sprite>();
        private Image[] _seatRings = new Image[4];
        private Coroutine _botRoutine;
        private bool _busy;
        private bool _choosingSuit;
        private float _pulseTime;
        private int _lastPromptRevision = -1;
        private int _lastResultRevision = -1;

        // ------------------------------------------------------------------
        // Lifecycle
        // ------------------------------------------------------------------
        private void Awake()
        {
            Application.targetFrameRate = 60;
            Screen.sleepTimeout = SleepTimeout.NeverSleep;

            UiKit.BodyFont = LoadFont("Fonts/HacenLiner");
            UiKit.DisplayFont = LoadFont("Fonts/Sukar");
            if (UiKit.BodyFont == null)
            {
                try { UiKit.BodyFont = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf"); }
                catch { UiKit.BodyFont = null; }
            }
            if (UiKit.DisplayFont == null) UiKit.DisplayFont = UiKit.BodyFont;

            _sound = gameObject.AddComponent<SoundManager>();
            _sound.Init();
            UiKit.AnyButtonClicked = () =>
            {
                _sound.ArmMusic();
                _sound.PlayClick();
            };

            if (UnityEngine.Object.FindFirstObjectByType<AudioListener>() == null)
                gameObject.AddComponent<AudioListener>();

            UiKit.CreateCanvas(out _stage);
            Transform contentTransform = _stage.Find("Stage Content");
            _content = contentTransform != null ? contentTransform.GetComponent<RectTransform>() : _stage;

            ShowMenu();
        }

        private static Font LoadFont(string path)
        {
            try { return Resources.Load<Font>(path); }
            catch { return null; }
        }

        private void Update()
        {
            if (_engine != null && _seatRings != null)
            {
                _pulseTime += Time.unscaledDeltaTime;
                float glow = 0.48f + 0.30f * Mathf.Sin(_pulseTime * 3.4f);
                for (int seat = 0; seat < 4; seat++)
                {
                    Image ring = _seatRings[seat];
                    if (ring == null) continue;
                    bool active = (_engine.Phase == BalootEngine.PhaseBidding ||
                                   _engine.Phase == BalootEngine.PhasePlaying) &&
                                  _engine.Turn == seat;
                    Color c = ring.color;
                    c.a = active ? glow : 0.20f;
                    ring.color = c;
                    float scale = active ? 1f + 0.025f * Mathf.Sin(_pulseTime * 3.4f) : 1f;
                    ring.rectTransform.localScale = new Vector3(scale, scale, 1f);
                }
            }

            if (Input.GetMouseButtonDown(0) || Input.touchCount > 0)
                _sound.ArmMusic();
        }

        private void OnApplicationPause(bool paused)
        {
            if (paused) SaveGame();
        }

        private void OnApplicationFocus(bool focused)
        {
            if (!focused) SaveGame();
        }

        private void OnApplicationQuit()
        {
            SaveGame();
        }

        private void OnDestroy()
        {
            SaveGame();
        }

        // ------------------------------------------------------------------
        // Screens
        // ------------------------------------------------------------------
        private void ResetView()
        {
            StopBots();
            _dynamic = null;
            _soundButtonLabel = null;
            _seatRings = new Image[4];
            if (_content == null) return;
            for (int i = _content.childCount - 1; i >= 0; i--)
                Destroy(_content.GetChild(i).gameObject);
        }

        private void ShowMenu()
        {
            ResetView();
            _engine = null;
            _busy = false;
            _choosingSuit = false;

            UiKit.FullImage(_content, "Menu Background", Art("Art/menu-bg"), Color.white);
            Image vignette = UiKit.FullImage(_content, "Menu Vignette", null,
                new Color(0.26f, 0.13f, 0.05f, 0.055f));
            vignette.raycastTarget = false;

            UiKit.Label(_content, "Rebuild Badge", "إعادة بناء محلية من ملف 3.10.1", 23,
                new Color(0.44f, 0.29f, 0.14f, 0.9f), TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -54f),
                new Vector2(760f, 40f), UiKit.BodyFont, false);

            if (Art("Art/kammelna_logo") != null)
            {
                Image logo = UiKit.Card(_content, "Kammelna Logo", Art("Art/kammelna_logo"),
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 650f),
                    new Vector2(420f, 268f));
                logo.preserveAspect = true;
            }
            else
            {
                UiKit.Label(_content, "Title", "كملنا", 92, UiKit.Brown, TextAnchor.MiddleCenter,
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 650f),
                    new Vector2(800f, 140f), UiKit.DisplayFont);
            }

            if (Art("Art/Baloot_Logo") != null)
            {
                Image baloot = UiKit.Card(_content, "Baloot Logo", Art("Art/Baloot_Logo"),
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 355f),
                    new Vector2(780f, 229f));
                baloot.preserveAspect = true;
            }
            else
            {
                UiKit.Label(_content, "Baloot Text", "بلوت", 80, UiKit.Brown, TextAnchor.MiddleCenter,
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 355f),
                    new Vector2(800f, 140f), UiKit.DisplayFont);
            }

            UiKit.Label(_content, "Tagline", "بلوت أوفلاين مع ثلاثة خصوم آليين", 32,
                new Color(0.34f, 0.20f, 0.09f, 0.92f), TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 195f),
                new Vector2(900f, 52f), UiKit.BodyFont);

            BalootEngine saved = LoadSavedGame();

            UiKit.Button(_content, "Play Button", "العب بلوت",
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 55f),
                new Vector2(680f, 116f), UiKit.Green, UiKit.Cream, 42, StartNewGame, true, 24,
                UiKit.DisplayFont);

            if (saved != null)
            {
                UiKit.Button(_content, "Resume Button", "استئناف اللعب · جولة " + saved.RoundNumber,
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -82f),
                    new Vector2(680f, 104f), UiKit.Cream, UiKit.Brown, 32, () => ResumeGame(saved),
                    true, 22, UiKit.BodyFont);
            }

            UiKit.Button(_content, "Rules Button", "قواعد اللعب",
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                new Vector2(0f, saved != null ? -208f : -82f), new Vector2(560f, 96f),
                new Color(0.89f, 0.78f, 0.58f, 0.95f), UiKit.Brown, 32, ShowRules,
                false, 20, UiKit.BodyFont);

            UiKit.Button(_content, "About Button", "عن هذه النسخة",
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                new Vector2(0f, saved != null ? -318f : -192f), new Vector2(560f, 96f),
                new Color(0.89f, 0.78f, 0.58f, 0.95f), UiKit.Brown, 32, ShowAbout,
                false, 20, UiKit.BodyFont);

            Button soundButton = UiKit.Button(_content, "Sound Button",
                _sound.Enabled ? "الصوت: مفعل" : "الصوت: مغلق",
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                new Vector2(0f, saved != null ? -440f : -314f), new Vector2(330f, 78f),
                new Color(0.34f, 0.20f, 0.09f, 0.14f), UiKit.Brown, 27, ToggleSound,
                false, 18, UiKit.BodyFont);
            _soundButtonLabel = soundButton.transform.Find("Label")?.GetComponent<Text>();

            UiKit.Label(_content, "Footer", "الإصدار 3.10.1 · حزمة com.remalit.kammelna · دون اتصال",
                22, new Color(0.38f, 0.23f, 0.10f, 0.72f), TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 54f),
                new Vector2(960f, 38f), UiKit.BodyFont, false);

            UiKit.Label(_content, "Recovery Note", "أصول وصوتيات مستخرجة من الحزمة الأصلية · محرك إعادة بناء",
                20, new Color(0.38f, 0.23f, 0.10f, 0.58f), TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 108f),
                new Vector2(960f, 34f), UiKit.BodyFont, false);
        }

        private void ShowRules()
        {
            const string rules =
                "قواعد بلوت كما تعمل في هذه النسخة\n\n" +
                "• ٣٢ ورقة من سبعة إلى الآس في أربعة ألوان.\n" +
                "• توزيع خمس أوراق لكل لاعب، ثم ورقة أرض ظاهرة.\n" +
                "• مزاد من دورين: صن، حكم، أشكال، أو تمرير.\n" +
                "• الحكم يحدد لون الحكم، وورقة الأرض تعود للمشتري.\n" +
                "• اتباع اللون عند الإمكان، والقطع عند خلوه.\n" +
                "• ثماني أكلات، وآخر أكلة تضيف ١٠ نقاط.\n" +
                "• المشاريع: سرا، خمسين، مئة، أربعمئة.\n" +
                "• بلوت: ملك وبنت الحكم = ٢٠ نقطة خام.\n" +
                "• كبوت: أكل كل الأوراق = ٤٤ صن أو ٢٥ حكم.\n" +
                "• أول فريق يصل ١٥٢ نقطة يفوز بالمباراة.\n\n" +
                "حدود هذه الإعادة\n" +
                "• الخصوم لاعبون آليون محليون وليسوا لاعبين حقيقيين.\n" +
                "• لا تسجيل دخول، ولا شراء، ولا لعب جماعي أو خادم.\n" +
                "• الحكم المفتوح، وإعلان المشاريع التلقائي، وإدارة المزاد\n" +
                "  المتقدم مشمولة كإعادة بناء محدودة وموثقة.\n" +
                "• ترتيب الأوراق وجداول النقاط مأخوذة من النسخة ٣.١٠.١.";
            ShowInfoPage("قواعد اللعب", rules);
        }

        private void ShowAbout()
        {
            const string about =
                "كملنا — بلوت\n" +
                "إعادة بناء محلية للعبة أندرويد 3.10.1\n\n" +
                "الحزمة الأصلية: com.remalit.kammelna\n" +
                "الإصدار: 3.10.1 (305)\n" +
                "محرك الأصل: Unity 6000.3.8f1 · IL2CPP · ARM64\n" +
                "هذه النسخة: Unity WebGL · WebAssembly\n\n" +
                "ما الذي أُعيد بناؤه؟\n" +
                "• بطاقات وطاولة وشعارات وخطوط وأصوات من الحزمة.\n" +
                "• جداول الصن والحكم والنقاط والمشاريع والهدف ١٥٢.\n" +
                "• واجهة عربية من اليمين إلى اليسار مع تشكيل الحروف.\n" +
                "• محرك لعب ومزاد وخصوم آليون وحفظ محلي.\n\n" +
                "ما الذي لا يشمله؟\n" +
                "• لا يوجد اتصال بخوادم كملنا أو حسابات أو مشتريات.\n" +
                "• لا يدّعي هذا المشروع أنه العميل الرسمي للعبة.\n" +
                "• سلوك الخصوم الأصلي الكامل وأساليب المزاد المتقدمة\n" +
                "  غير مستعادة بالكامل، وهي موثقة في تقرير الاستعادة.\n\n" +
                "ملف الحفظ محلي في المتصفح، ويُستأنف بعد إعادة التحميل.";
            ShowInfoPage("عن هذه النسخة", about);
        }

        private void ShowInfoPage(string title, string body)
        {
            ResetView();
            UiKit.FullImage(_content, "Menu Background", Art("Art/menu-bg"), Color.white);
            Image dim = UiKit.FullImage(_content, "Dim", null, new Color(0.18f, 0.09f, 0.04f, 0.16f));
            dim.raycastTarget = false;

            Image panel = UiKit.Panel(_content, "Info Panel",
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, 20f),
                new Vector2(980f, 1560f), new Color(1f, 0.965f, 0.89f, 0.985f), 30, true, true);

            UiKit.Label(panel.transform, "Title", title, 54, UiKit.Brown, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -58f),
                new Vector2(860f, 85f), UiKit.DisplayFont);

            Text bodyText = UiKit.Label(panel.transform, "Body", body, 29,
                new Color(0.24f, 0.14f, 0.07f, 1f), TextAnchor.UpperRight,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -165f),
                new Vector2(860f, 1200f), UiKit.BodyFont, false);
            bodyText.lineSpacing = 1.20f;
            bodyText.verticalOverflow = VerticalWrapMode.Truncate;

            UiKit.Button(panel.transform, "Back", "عودة",
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 42f),
                new Vector2(520f, 100f), UiKit.Green, UiKit.Cream, 38, ShowMenu, true, 22,
                UiKit.DisplayFont);
        }

        // ------------------------------------------------------------------
        // Table
        // ------------------------------------------------------------------
        private void StartNewGame()
        {
            int seed = unchecked((int)DateTime.UtcNow.Ticks) ^ Guid.NewGuid().GetHashCode();
            _engine = new BalootEngine(seed, 0);
            _choosingSuit = false;
            _busy = false;
            _lastPromptRevision = -1;
            _lastResultRevision = -1;
            _sound.PlayPlayNow();
            ShowTable();
            SaveGame();
        }

        private void ResumeGame(BalootEngine saved)
        {
            if (saved == null) { ShowMenu(); return; }
            _engine = saved;
            _choosingSuit = false;
            _busy = false;
            _lastPromptRevision = -1;
            _lastResultRevision = -1;
            ShowTable();
        }

        private void ShowTable()
        {
            ResetView();
            _tableRoot();
            RefreshAll();
            KickBots();
        }

        private void _tableRoot()
        {
            RectTransform table = UiKit.NewRect(_content, "Table");
            UiKit.Stretch(table);
            UiKit.FullImage(table, "Game Background", Art("Art/game-bg"), Color.white);

            Image shade = UiKit.FullImage(table, "Table Shade", null,
                new Color(0.16f, 0.08f, 0.03f, 0.08f));
            shade.raycastTarget = false;

            _dynamic = UiKit.NewRect(_content, "Dynamic");
            UiKit.Stretch(_dynamic);
        }

        private void RefreshAll()
        {
            if (_engine == null || _dynamic == null) return;
            Clear(_dynamic);
            _seatRings = new Image[4];

            BuildStatus();
            BuildSeats();
            BuildFloor();
            BuildTrick();
            BuildHand();
            BuildAuction();
            BuildResult();
            SoundHooks();
        }

        private static void Clear(Transform parent)
        {
            if (parent == null) return;
            for (int i = parent.childCount - 1; i >= 0; i--)
                Destroy(parent.GetChild(i).gameObject);
        }

        private void BuildStatus()
        {
            Image bar = UiKit.Panel(_dynamic, "Status Bar",
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), Vector2.zero,
                new Vector2(1080f, 270f), new Color(0.13f, 0.072f, 0.032f, 0.945f), 0, false, false);

            UiKit.Button(bar.transform, "Menu", "القائمة",
                new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(24f, -18f),
                new Vector2(154f, 62f), new Color(0.91f, 0.77f, 0.48f, 0.16f), UiKit.Cream,
                25, ReturnToMenu, false, 16, UiKit.BodyFont);

            Button sound = UiKit.Button(bar.transform, "Sound", "الصوت",
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-24f, -18f),
                new Vector2(154f, 62f), new Color(0.91f, 0.77f, 0.48f, 0.16f), UiKit.Cream,
                25, ToggleSound, false, 16, UiKit.BodyFont);

            // Opponent team (left in RTL reading, but scores are laid out as two ends).
            Image opponentChip = UiKit.Panel(bar.transform, "Opponent Score",
                new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(24f, -96f),
                new Vector2(296f, 146f), new Color(0.92f, 0.80f, 0.56f, 0.10f), 18, false, false);
            UiKit.Label(opponentChip.transform, "Name", "الخصوم", 27, new Color(0.93f, 0.84f, 0.66f, 0.9f),
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -12f), new Vector2(250f, 38f), UiKit.BodyFont, false);
            UiKit.Label(opponentChip.transform, "Score", _engine.Score(1).ToString(), 56, UiKit.Cream,
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -47f), new Vector2(250f, 84f), UiKit.DisplayFont);

            Image myChip = UiKit.Panel(bar.transform, "My Score",
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-24f, -96f),
                new Vector2(296f, 146f), new Color(0.94f, 0.72f, 0.25f, 0.17f), 18, false, false);
            UiKit.Label(myChip.transform, "Name", "فريقك", 27, UiKit.Gold,
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -12f), new Vector2(250f, 38f), UiKit.BodyFont, false);
            UiKit.Label(myChip.transform, "Score", _engine.Score(0).ToString(), 56, UiKit.Gold,
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -47f), new Vector2(250f, 84f), UiKit.DisplayFont);

            string round = "الهدف 152 · الجولة " + Mathf.Max(1, _engine.RoundNumber);
            UiKit.Label(bar.transform, "Target", round, 29, new Color(0.93f, 0.83f, 0.63f, 0.9f),
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -105f), new Vector2(400f, 44f), UiKit.BodyFont);

            UiKit.Label(bar.transform, "Contract", ContractLine(), 29, UiKit.Gold,
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -157f), new Vector2(420f, 46f), UiKit.DisplayFont);

            Image divider = UiKit.Image(bar.transform, "Divider", UiKit.White(), UiKit.Gold);
            RectTransform dr = divider.rectTransform;
            dr.anchorMin = new Vector2(0f, 0f);
            dr.anchorMax = new Vector2(1f, 0f);
            dr.pivot = new Vector2(0.5f, 0f);
            dr.anchoredPosition = Vector2.zero;
            dr.sizeDelta = new Vector2(0f, 3f);

            // Small sound-state dot on the sound button.
            if (!_sound.Enabled)
            {
                Image dot = UiKit.Image(sound.transform, "Off Dot", UiKit.Circle(), UiKit.Red);
                UiKit.Place(dot.rectTransform, new Vector2(1f, 1f), new Vector2(1f, 1f),
                    new Vector2(-8f, -8f), new Vector2(15f, 15f));
            }
        }

        private string ContractLine()
        {
            if (_engine.Phase == BalootEngine.PhaseBidding)
            {
                return _engine.BidRound == 1 ? "المزاد — الدور الأول" : "المزاد — الدور الثاني";
            }
            if (_engine.Mode == BalootEngine.ModeHokom)
                return "حكم · " + BalootEngine.SuitNameAr(_engine.Trump);
            if (_engine.Mode == BalootEngine.ModeSun) return "صن";
            if (_engine.Mode == BalootEngine.ModeAshkal) return "أشكال";
            return "بانتظار المزاد";
        }

        private void BuildSeats()
        {
            Vector2[] positions =
            {
                Vector2.zero,
                new Vector2(410f, 35f),
                new Vector2(0f, 520f),
                new Vector2(-410f, 35f)
            };

            for (int seat = 1; seat <= 3; seat++)
            {
                Vector2 pos = positions[seat];
                RectTransform group = UiKit.NewRect(_dynamic, "Seat " + seat);
                UiKit.Place(group, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                    pos, new Vector2(180f, 180f));

                int count = _engine.HandCount(seat);
                if (count > 0)
                {
                    for (int k = 0; k < 3; k++)
                    {
                        Image back = UiKit.Card(group, "Back " + k, CardBack(),
                            new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                            new Vector2((k - 1) * 17f, -42f), new Vector2(48f, 70f));
                        back.rectTransform.localRotation = Quaternion.Euler(0f, 0f, (k - 1) * 11f);
                        Color bc = back.color; bc.a = 0.93f; back.color = bc;
                    }
                }

                Image ring = UiKit.Image(group, "Turn Ring", UiKit.Ring(), UiKit.Gold);
                UiKit.Place(ring.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                    new Vector2(0f, 4f), new Vector2(170f, 170f));
                _seatRings[seat] = ring;

                Image avatarBack = UiKit.Image(group, "Avatar Back", UiKit.Circle(),
                    new Color(0.10f, 0.055f, 0.025f, 0.95f));
                UiKit.Place(avatarBack.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                    new Vector2(0f, 4f), new Vector2(142f, 142f));

                Sprite avatarSprite = Art("Art/avatar" + (seat == 2 ? 1 : seat));
                if (avatarSprite != null)
                {
                    Image avatar = UiKit.Image(group, "Avatar", avatarSprite, Color.white);
                    UiKit.Place(avatar.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                        new Vector2(0f, 4f), new Vector2(132f, 132f));
                    avatar.preserveAspect = true;
                    avatar.raycastTarget = false;
                }

                string name = seat == 2 ? "شريكك" : (seat == 1 ? "خصم ١" : "خصم ٢");
                Color nameColor = _engine.Bidder == seat ? UiKit.Gold : UiKit.Cream;
                UiKit.Label(group, "Name", name, 28, nameColor, TextAnchor.MiddleCenter,
                    new Vector2(0.5f, 0f), new Vector2(0.5f, 1f), new Vector2(0f, -18f),
                    new Vector2(290f, 42f), UiKit.BodyFont);

                if (_engine.Phase >= BalootEngine.PhasePlaying && _engine.Bidder == seat)
                {
                    UiKit.Label(group, "Buyer", "المشتري", 21, UiKit.Gold, TextAnchor.MiddleCenter,
                        new Vector2(0.5f, 0f), new Vector2(0.5f, 1f), new Vector2(0f, -60f),
                        new Vector2(200f, 34f), UiKit.BodyFont);
                }

                if (count > 0)
                {
                    Image badge = UiKit.Image(group, "Count Badge", UiKit.Circle(),
                        new Color(0.12f, 0.06f, 0.028f, 0.96f));
                    UiKit.Place(badge.rectTransform, new Vector2(1f, 0.5f), new Vector2(0.5f, 0.5f),
                        new Vector2(-2f, -56f), new Vector2(42f, 42f));
                    UiKit.Label(badge.transform, "Count", count.ToString(), 24, UiKit.Cream,
                        TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                        Vector2.zero, new Vector2(40f, 40f), UiKit.BodyFont, false);
                }
            }
        }

        private void BuildFloor()
        {
            if (_engine.Phase != BalootEngine.PhaseBidding || !BalootEngine.ValidCard(_engine.FloorCard))
                return;

            RectTransform area = UiKit.NewRect(_dynamic, "Floor");
            UiKit.Place(area, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                new Vector2(0f, 265f), new Vector2(180f, 250f));

            Image glow = UiKit.Image(area, "Floor Glow", Art("Art/cards/glow"), UiKit.Alpha(UiKit.Gold, 0.55f));
            UiKit.Place(glow.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                new Vector2(0f, -12f), new Vector2(160f, 228f));
            glow.preserveAspect = true;

            Image card = UiKit.Card(area, "Floor Card", CardSprite(_engine.FloorCard),
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -8f),
                new Vector2(116f, 170f));
            card.preserveAspect = true;

            UiKit.Label(area, "Floor Label", "ورقة الأرض", 24, UiKit.Gold, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, 4f),
                new Vector2(220f, 36f), UiKit.BodyFont);
        }

        private void BuildTrick()
        {
            Vector2[] slots =
            {
                new Vector2(0f, -268f),
                new Vector2(210f, -95f),
                new Vector2(0f, 72f),
                new Vector2(-210f, -95f)
            };

            for (int i = 0; i < 4; i++)
            {
                Image slot = UiKit.Image(_dynamic, "Trick Slot " + i, UiKit.Ring(),
                    new Color(0.95f, 0.81f, 0.52f, 0.09f));
                UiKit.Place(slot.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                    slots[i], new Vector2(170f, 170f));
            }

            for (int i = 0; i < _engine.TrickCount; i++)
            {
                int player = _engine.TrickPlayer(i);
                int card = _engine.TrickCard(i);
                if (!BalootEngine.ValidSeat(player) || !BalootEngine.ValidCard(card)) continue;
                int rel = (player - _engine.HumanSeat + 4) & 3;
                bool winner = _engine.Phase == BalootEngine.PhaseTrickReview &&
                              _engine.TrickWinner == player;
                RectTransform holder = UiKit.NewRect(_dynamic, "Trick Card " + i);
                UiKit.Place(holder, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                    slots[rel], new Vector2(132f, 194f));
                if (winner) holder.localScale = Vector3.one * 1.05f;

                if (winner)
                {
                    Image glow = UiKit.Image(holder, "Win Glow", Art("Art/cards/glow"),
                        UiKit.Alpha(UiKit.Gold, 0.85f));
                    UiKit.Stretch(glow.rectTransform);
                    glow.preserveAspect = true;
                    glow.rectTransform.offsetMin = new Vector2(-26f, -26f);
                    glow.rectTransform.offsetMax = new Vector2(26f, 26f);
                }

                Image shadow = UiKit.Image(holder, "Shadow", UiKit.Rounded(12),
                    new Color(0f, 0f, 0f, 0.35f));
                UiKit.Stretch(shadow.rectTransform);
                shadow.rectTransform.offsetMin = new Vector2(5f, -8f);
                shadow.rectTransform.offsetMax = new Vector2(5f, -8f);

                Image face = UiKit.Image(holder, "Face", CardSprite(card), Color.white);
                UiKit.Stretch(face.rectTransform);
                face.preserveAspect = true;
                if (card == -1) continue;

                if (i == _engine.TrickCount - 1)
                {
                    PopIn pop = holder.gameObject.AddComponent<PopIn>();
                    pop.From = 0.78f;
                    pop.Duration = 0.20f;
                }
            }

            if (_engine.Phase == BalootEngine.PhaseTrickReview && _engine.TrickCount == 4)
            {
                int winner = _engine.TrickWinner;
                string msg = BalootEngine.TeamOf(winner) == BalootEngine.TeamOf(_engine.HumanSeat)
                    ? "الأكلة لفريقك" : "الأكلة للخصوم";
                UiKit.Label(_dynamic, "Trick Winner", msg, 30, UiKit.Gold, TextAnchor.MiddleCenter,
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -370f),
                    new Vector2(680f, 48f), UiKit.DisplayFont);
            }
        }

        private void BuildHand()
        {
            Image tray = UiKit.Panel(_dynamic, "Hand Tray",
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 62f),
                new Vector2(1010f, 284f), new Color(0.10f, 0.055f, 0.025f, 0.58f), 34, false, false);
            tray.rectTransform.SetAsFirstSibling();

            int n = _engine.HandCount(_engine.HumanSeat);
            if (n <= 0)
            {
                UiKit.Label(tray.transform, "Empty", "لا توجد أوراق في يدك", 28,
                    new Color(0.94f, 0.84f, 0.64f, 0.75f), TextAnchor.MiddleCenter,
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero,
                    new Vector2(800f, 50f), UiKit.BodyFont);
                return;
            }

            List<int> cards = new List<int>(n);
            for (int i = 0; i < n; i++) cards.Add(_engine.HandCard(_engine.HumanSeat, i));
            int trump = _engine.Mode == BalootEngine.ModeHokom ? _engine.Trump : -1;
            cards.Sort((a, b) =>
            {
                int sa = SuitOrder(a, trump), sb = SuitOrder(b, trump);
                if (sa != sb) return sa.CompareTo(sb);
                return BalootEngine.RankOf(a).CompareTo(BalootEngine.RankOf(b));
            });

            float step = n <= 1 ? 0f : Mathf.Min(116f, (930f - 132f) / (n - 1));
            float total = 132f + step * (n - 1);
            float startX = -total * 0.5f + 66f;
            bool interactive = !_busy && _engine.Phase == BalootEngine.PhasePlaying &&
                               _engine.IsHumanTurn;

            for (int i = 0; i < n; i++)
            {
                int card = cards[i];
                bool legal = interactive && _engine.IsLegal(card);
                float x = startX + step * i;
                float y = -720f + (legal ? 26f : 0f);

                RectTransform holder = UiKit.NewRect(_dynamic, "Hand Card " + i);
                UiKit.Place(holder, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                    new Vector2(x, y), new Vector2(132f, 194f));
                holder.localRotation = Quaternion.Euler(0f, 0f, (i - (n - 1) * 0.5f) * 1.05f);

                if (legal)
                {
                    Image glow = UiKit.Image(holder, "Playable Glow", Art("Art/cards/glow"),
                        UiKit.Alpha(UiKit.Gold, 0.82f));
                    UiKit.Stretch(glow.rectTransform);
                    glow.preserveAspect = true;
                    glow.rectTransform.offsetMin = new Vector2(-16f, -20f);
                    glow.rectTransform.offsetMax = new Vector2(16f, 20f);
                }

                Image shadow = UiKit.Image(holder, "Shadow", UiKit.Rounded(12),
                    new Color(0f, 0f, 0f, 0.38f));
                UiKit.Stretch(shadow.rectTransform);
                shadow.rectTransform.offsetMin = new Vector2(4f, -8f);
                shadow.rectTransform.offsetMax = new Vector2(4f, -8f);

                Image face = UiKit.Image(holder, "Face", CardSprite(card),
                    legal ? Color.white : new Color(0.63f, 0.61f, 0.60f, 1f));
                UiKit.Stretch(face.rectTransform);
                face.preserveAspect = true;
                face.raycastTarget = true;

                if (CardSprite(card) == null)
                {
                    UiKit.Label(holder, "Fallback", RankLabel(card) + " " + BalootEngine.SuitNameAr(BalootEngine.SuitOf(card)),
                        22, UiKit.Ink, TextAnchor.MiddleCenter,
                        new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                        new Vector2(0f, 10f), new Vector2(120f, 80f), UiKit.BodyFont);
                }

                if (legal)
                {
                    Button button = face.gameObject.AddComponent<Button>();
                    button.targetGraphic = face;
                    button.navigation = new Navigation { mode = Navigation.Mode.None };
                    ColorBlock block = button.colors;
                    block.normalColor = Color.white;
                    block.highlightedColor = new Color(1.06f, 1.06f, 1.06f, 1f);
                    block.pressedColor = new Color(0.86f, 0.86f, 0.86f, 1f);
                    block.fadeDuration = 0.06f;
                    button.colors = block;
                    int captured = card;
                    button.onClick.AddListener(() =>
                    {
                        UiKit.AnyButtonClicked?.Invoke();
                        PlayHumanCard(captured);
                    });
                    face.gameObject.AddComponent<PressFx>();
                }
            }

            if (interactive)
            {
                UiKit.Label(_dynamic, "Hand Hint", "اختر ورقة مسموحة — الأوراق المرتفعة", 25,
                    new Color(0.96f, 0.87f, 0.68f, 0.88f), TextAnchor.MiddleCenter,
                    new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 34f),
                    new Vector2(900f, 36f), UiKit.BodyFont, false);
            }
        }

        private void BuildAuction()
        {
            if (_engine.Phase != BalootEngine.PhaseBidding) return;
            if (_engine.Turn != _engine.HumanSeat) return;

            if (_choosingSuit)
            {
                Image panel = UiKit.Panel(_dynamic, "Suit Panel",
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -395f),
                    new Vector2(970f, 335f), new Color(0.14f, 0.078f, 0.036f, 0.97f), 26, true, true);
                PopIn pop = panel.gameObject.AddComponent<PopIn>();
                pop.From = 0.9f;
                pop.Duration = 0.18f;

                UiKit.Label(panel.transform, "Title", "اختر لون الحكم", 34, UiKit.Gold,
                    TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                    new Vector2(0f, -28f), new Vector2(900f, 52f), UiKit.DisplayFont);

                int mask = _engine.BidSuitMask();
                List<int> suits = new List<int>();
                for (int s = 0; s < 4; s++) if ((mask & (1 << s)) != 0) suits.Add(s);

                float bw = 202f, suitGap = 16f;
                float total = suits.Count * bw + (suits.Count - 1) * suitGap;
                float startX = -total * 0.5f + bw * 0.5f;
                for (int i = 0; i < suits.Count; i++)
                {
                    int suit = suits[i];
                    Button b = UiKit.Button(panel.transform, "Suit " + suit, "",
                        new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                        new Vector2(startX + i * (bw + suitGap), 8f), new Vector2(bw, 122f),
                        new Color(0.97f, 0.89f, 0.72f, 1f), UiKit.Brown, 1, () => ChooseSuit(suit),
                        true, 18, UiKit.BodyFont);

                    Image icon = UiKit.Image(b.transform, "Icon", UiKit.SuitIcon(suit), Color.white);
                    UiKit.Place(icon.rectTransform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                        new Vector2(0f, -12f), new Vector2(48f, 48f));
                    icon.preserveAspect = true;
                    UiKit.Label(b.transform, "SuitName", BalootEngine.SuitNameAr(suit), 27,
                        UiKit.Brown, TextAnchor.MiddleCenter, new Vector2(0.5f, 0f),
                        new Vector2(0.5f, 0f), new Vector2(0f, 8f), new Vector2(190f, 38f),
                        UiKit.BodyFont, false);
                }

                UiKit.Button(panel.transform, "Cancel", "رجوع",
                    new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 18f),
                    new Vector2(260f, 66f), new Color(0.88f, 0.79f, 0.62f, 0.20f), UiKit.Cream,
                    28, () => { _choosingSuit = false; RefreshAll(); }, false, 16, UiKit.BodyFont);
                return;
            }

            Image bidPanel = UiKit.Panel(_dynamic, "Bid Panel",
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -420f),
                new Vector2(970f, 246f), new Color(0.14f, 0.078f, 0.036f, 0.97f), 26, true, true);
            PopIn appear = bidPanel.gameObject.AddComponent<PopIn>();
            appear.From = 0.9f;
            appear.Duration = 0.18f;

            UiKit.Label(bidPanel.transform, "Title", "دورك — ما هو اختيارك؟", 34, UiKit.Gold,
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -24f), new Vector2(900f, 50f), UiKit.DisplayFont);

            int bidMask = _engine.BidMask();
            List<int> actions = new List<int>();
            if ((bidMask & 1) != 0) actions.Add(BalootEngine.BidSun);
            if ((bidMask & 2) != 0) actions.Add(BalootEngine.BidHokom);
            if ((bidMask & 8) != 0) actions.Add(BalootEngine.BidAshkal);
            if ((bidMask & 4) != 0) actions.Add(BalootEngine.BidPass);

            float width = actions.Count >= 4 ? 205f : (actions.Count == 3 ? 240f : 300f);
            float gap = 16f;
            float totalWidth = actions.Count * width + (actions.Count - 1) * gap;
            float start = -totalWidth * 0.5f + width * 0.5f;

            for (int i = 0; i < actions.Count; i++)
            {
                int action = actions[i];
                Color bg = UiKit.Cream;
                Color fg = UiKit.Ink;
                if (action == BalootEngine.BidSun) { bg = UiKit.Gold; fg = UiKit.Ink; }
                else if (action == BalootEngine.BidHokom) { bg = UiKit.Green; fg = UiKit.Cream; }
                else if (action == BalootEngine.BidAshkal) { bg = UiKit.Brown; fg = UiKit.Cream; }
                else { bg = new Color(0.91f, 0.82f, 0.66f, 1f); fg = UiKit.Brown; }

                string label = action == BalootEngine.BidSun ? "صن" :
                    action == BalootEngine.BidHokom ? "حكم" :
                    action == BalootEngine.BidAshkal ? "أشكال" : "تمرير";
                UiKit.Button(bidPanel.transform, "Bid " + action, label,
                    new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                    new Vector2(start + i * (width + gap), -24f), new Vector2(width, 100f),
                    bg, fg, 34, () => ChooseAction(action), true, 20, UiKit.DisplayFont);
            }
        }

        private void BuildResult()
        {
            if (_engine.Phase != BalootEngine.PhaseRoundReview &&
                _engine.Phase != BalootEngine.PhaseGameOver) return;

            bool over = _engine.Phase == BalootEngine.PhaseGameOver;
            Image dim = UiKit.FullImage(_dynamic, "Result Dim", UiKit.White(),
                new Color(0.035f, 0.018f, 0.008f, 0.72f));
            dim.raycastTarget = true;

            Image panel = UiKit.Panel(_dynamic, "Result Panel",
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -10f),
                new Vector2(940f, 1240f), new Color(0.12f, 0.068f, 0.032f, 0.985f), 30, true, true);
            PopIn pop = panel.gameObject.AddComponent<PopIn>();
            pop.From = 0.92f;
            pop.Duration = 0.24f;

            string title;
            if (over)
            {
                title = _engine.WinnerTeam == BalootEngine.TeamOf(_engine.HumanSeat)
                    ? "فاز فريقك!" : "فاز الخصوم";
            }
            else
            {
                if (_engine.RoundScore(0) > _engine.RoundScore(1)) title = "كسبت الجولة";
                else if (_engine.RoundScore(1) > _engine.RoundScore(0)) title = "خسرت الجولة";
                else title = "انتهت الجولة بالتعادل";
            }

            UiKit.Label(panel.transform, "Title", title, 54, UiKit.Gold, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -44f),
                new Vector2(860f, 80f), UiKit.DisplayFont);

            string subtitle = "الجولة " + Mathf.Max(1, _engine.RoundNumber) + " · " + ContractLine();
            UiKit.Label(panel.transform, "Subtitle", subtitle, 28, new Color(0.94f, 0.85f, 0.68f, 0.9f),
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -132f), new Vector2(840f, 42f), UiKit.BodyFont, false);

            UiKit.Label(panel.transform, "Header Round", "الجولة", 23, UiKit.Gold, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(-40f, -195f),
                new Vector2(190f, 34f), UiKit.BodyFont, false);
            UiKit.Label(panel.transform, "Header Total", "المجموع", 23, UiKit.Gold, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(-290f, -195f),
                new Vector2(210f, 34f), UiKit.BodyFont, false);

            BuildScoreRow(panel.transform, -246f, 0, true);
            BuildScoreRow(panel.transform, -404f, 1, false);

            int p0 = _engine.RoundPoints(0), p1 = _engine.RoundPoints(1);
            int j0 = _engine.ProjectScore(0), j1 = _engine.ProjectScore(1);
            string detail = "نقاط الورق: " + p0 + " — " + p1 + "\nالمشاريع: " + j0 + " — " + j1;
            if (_engine.Mode == BalootEngine.ModeHokom)
                detail += "\nالأكلة الأخيرة: +10 · كبوت الحكم: +25";
            else
                detail += "\nالأكلة الأخيرة: +10 · كبوت الصن: +44";
            UiKit.Label(panel.transform, "Detail", detail, 26, new Color(0.93f, 0.85f, 0.68f, 0.92f),
                TextAnchor.MiddleCenter, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(0f, -555f), new Vector2(850f, 115f), UiKit.BodyFont, false);

            string extra = "";
            if (_engine.BalootAwarded) extra += "بلوت ناجح!  ";
            if (_engine.Taken(0) == 8 || _engine.Taken(1) == 8) extra += "كبوت!  ";
            if (extra.Length == 0) extra = "الهدف 152 نقطة";
            UiKit.Label(panel.transform, "Extra", extra.Trim(), 30, UiKit.Gold, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -690f),
                new Vector2(820f, 48f), UiKit.DisplayFont);

            if (over)
            {
                UiKit.Button(panel.transform, "Again", "لعبة جديدة", new Vector2(0.5f, 1f),
                    new Vector2(0.5f, 1f), new Vector2(0f, -790f), new Vector2(620f, 108f),
                    UiKit.Green, UiKit.Cream, 38, StartNewGame, true, 24, UiKit.DisplayFont);
            }
            else
            {
                UiKit.Button(panel.transform, "Continue", "متابعة", new Vector2(0.5f, 1f),
                    new Vector2(0.5f, 1f), new Vector2(0f, -790f), new Vector2(620f, 108f),
                    UiKit.Green, UiKit.Cream, 38, ContinueRound, true, 24, UiKit.DisplayFont);
            }

            UiKit.Button(panel.transform, "To Menu", "القائمة", new Vector2(0.5f, 1f),
                new Vector2(0.5f, 1f), new Vector2(0f, -920f), new Vector2(420f, 80f),
                new Color(0.90f, 0.81f, 0.65f, 0.18f), UiKit.Cream, 30, ReturnToMenu,
                false, 20, UiKit.BodyFont);

            UiKit.Label(panel.transform, "Footer", "الهدف 152 · إعادة بناء محلية دون اتصال", 20,
                new Color(0.92f, 0.84f, 0.68f, 0.55f), TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -1040f),
                new Vector2(820f, 34f), UiKit.BodyFont, false);
        }

        private void BuildScoreRow(Transform parent, float y, int team, bool highlight)
        {
            Color rowColor = highlight
                ? new Color(0.94f, 0.72f, 0.25f, 0.16f)
                : new Color(0.92f, 0.80f, 0.56f, 0.08f);
            Image row = UiKit.Panel(parent, "Score Row " + team,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, y),
                new Vector2(850f, 142f), rowColor, 18, false, false);

            UiKit.Label(row.transform, "Team", team == 0 ? "فريقك" : "الخصوم", 33,
                highlight ? UiKit.Gold : UiKit.Cream, TextAnchor.MiddleRight,
                new Vector2(1f, 0.5f), new Vector2(1f, 0.5f), new Vector2(-26f, 0f),
                new Vector2(280f, 70f), UiKit.DisplayFont);

            UiKit.Label(row.transform, "Round", _engine.RoundScore(team).ToString(), 56,
                highlight ? UiKit.Gold : UiKit.Cream, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-45f, 0f),
                new Vector2(180f, 100f), UiKit.DisplayFont);

            UiKit.Label(row.transform, "Total", _engine.Score(team).ToString(), 44,
                new Color(0.95f, 0.87f, 0.71f, 0.95f), TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-292f, 0f),
                new Vector2(200f, 90f), UiKit.DisplayFont);
        }

        // ------------------------------------------------------------------
        // Actions
        // ------------------------------------------------------------------
        private void ChooseAction(int action)
        {
            if (_engine == null || _engine.Phase != BalootEngine.PhaseBidding) return;
            if (_engine.Turn != _engine.HumanSeat || _busy) return;

            if (action == BalootEngine.BidHokom)
            {
                _choosingSuit = true;
                RefreshAll();
                return;
            }

            if (!_engine.Bid(action, -1)) return;
            _choosingSuit = false;
            SaveGame();
            RefreshAll();
            KickBots();
        }

        private void ChooseSuit(int suit)
        {
            if (_engine == null || _engine.Phase != BalootEngine.PhaseBidding) return;
            if (_engine.Turn != _engine.HumanSeat || _busy) return;
            if (!_engine.Bid(BalootEngine.BidHokom, suit)) return;
            _choosingSuit = false;
            SaveGame();
            RefreshAll();
            KickBots();
        }

        private void PlayHumanCard(int card)
        {
            if (_engine == null || _busy) return;
            if (_engine.Phase != BalootEngine.PhasePlaying || !_engine.IsHumanTurn) return;
            if (!_engine.PlayCard(card)) return;

            _sound.PlayCard();
            SaveGame();
            _busy = true;
            RefreshAll();
            KickBots();
        }

        private void ContinueRound()
        {
            if (_engine == null || _engine.Phase != BalootEngine.PhaseRoundReview) return;
            _engine.Advance();
            SaveGame();
            RefreshAll();
            KickBots();
        }

        private void KickBots()
        {
            StopBots();
            if (_engine == null) return;
            if (_engine.Phase == BalootEngine.PhaseRoundReview ||
                _engine.Phase == BalootEngine.PhaseGameOver) return;
            if (_engine.Turn == _engine.HumanSeat &&
                (_engine.Phase == BalootEngine.PhaseBidding ||
                 _engine.Phase == BalootEngine.PhasePlaying)) return;
            _botRoutine = StartCoroutine(BotLoop());
        }

        private void StopBots()
        {
            if (_botRoutine != null)
            {
                StopCoroutine(_botRoutine);
                _botRoutine = null;
            }
        }

        private IEnumerator BotLoop()
        {
            _busy = true;
            int guard = 0;
            while (_engine != null && guard++ < 600)
            {
                if (_engine.Phase == BalootEngine.PhaseRoundReview ||
                    _engine.Phase == BalootEngine.PhaseGameOver) break;
                if ((_engine.Phase == BalootEngine.PhaseBidding ||
                     _engine.Phase == BalootEngine.PhasePlaying) &&
                    _engine.Turn == _engine.HumanSeat) break;

                if (_engine.Phase == BalootEngine.PhaseTrickReview)
                    yield return new WaitForSeconds(0.92f);
                else
                    yield return new WaitForSeconds(0.46f);

                if (_engine == null) yield break;
                bool progressed = _engine.Advance();
                if (!progressed) break;

                if (_engine.LastAction == 3) _sound.PlayCard();
                SaveGame();
                RefreshAll();

                if (_engine.Phase == BalootEngine.PhaseRoundReview ||
                    _engine.Phase == BalootEngine.PhaseGameOver) break;
            }

            _busy = false;
            if (_engine != null)
            {
                RefreshAll();
                SaveGame();
            }
            _botRoutine = null;
        }

        private void ReturnToMenu()
        {
            SaveGame();
            ShowMenu();
        }

        private void ToggleSound()
        {
            _sound.Toggle();
            if (_soundButtonLabel != null)
                UiKit.SetLabel(_soundButtonLabel, _sound.Enabled ? "الصوت: مفعل" : "الصوت: مغلق");
            if (_dynamic != null && _engine != null) RefreshAll();
        }

        // ------------------------------------------------------------------
        // Save / sound hooks
        // ------------------------------------------------------------------
        private void SaveGame()
        {
            if (_engine == null) return;
            try
            {
                PlayerPrefs.SetString(SaveKey, _engine.SaveToString());
                PlayerPrefs.SetString(SaveKey + ".note", _engine.DebugSummary());
                PlayerPrefs.Save();
            }
            catch (Exception ex)
            {
                Debug.LogWarning("Kammelna save failed: " + ex.Message);
            }
        }

        private static BalootEngine LoadSavedGame()
        {
            if (!PlayerPrefs.HasKey(SaveKey)) return null;
            BalootEngine saved = BalootEngine.FromSaveString(PlayerPrefs.GetString(SaveKey));
            if (saved == null)
            {
                PlayerPrefs.DeleteKey(SaveKey);
                PlayerPrefs.DeleteKey(SaveKey + ".note");
                PlayerPrefs.Save();
            }
            return saved;
        }

        private void SoundHooks()
        {
            if (_engine.Phase == BalootEngine.PhasePlaying && _engine.IsHumanTurn && !_busy &&
                _lastPromptRevision != _engine.Revision)
            {
                _lastPromptRevision = _engine.Revision;
                _sound.PlayTurn();
            }

            if ((_engine.Phase == BalootEngine.PhaseRoundReview ||
                 _engine.Phase == BalootEngine.PhaseGameOver) &&
                _lastResultRevision != _engine.Revision)
            {
                _lastResultRevision = _engine.Revision;
                bool playerWon;
                bool over = _engine.Phase == BalootEngine.PhaseGameOver;
                if (over)
                    playerWon = _engine.WinnerTeam == BalootEngine.TeamOf(_engine.HumanSeat);
                else
                    playerWon = _engine.RoundScore(0) > _engine.RoundScore(1);
                if (over)
                {
                    if (playerWon) _sound.PlayWinGame();
                    else _sound.PlayLoseGame();
                }
                else
                {
                    if (playerWon) _sound.PlayWinRound();
                    else _sound.PlayLoseRound();
                }
            }
        }

        // ------------------------------------------------------------------
        // Small helpers
        // ------------------------------------------------------------------
        private Sprite Art(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            if (_sprites.TryGetValue(path, out Sprite cached)) return cached;
            Texture2D tex = Resources.Load<Texture2D>(path);
            if (tex == null)
            {
                _sprites[path] = null;
                return null;
            }
            Sprite sprite = Sprite.Create(tex, new Rect(0f, 0f, tex.width, tex.height),
                new Vector2(0.5f, 0.5f), 100f);
            sprite.name = path;
            _sprites[path] = sprite;
            return sprite;
        }

        private Sprite CardBack() => Art("Art/cards/back");

        private Sprite CardSprite(int card)
        {
            if (!BalootEngine.ValidCard(card)) return null;
            string path = CardPath(card);
            if (_cardSprites.TryGetValue(path, out Sprite cached)) return cached;
            Sprite sprite = Art(path);
            _cardSprites[path] = sprite;
            return sprite;
        }

        private static string CardPath(int card)
        {
            int suit = BalootEngine.SuitOf(card);
            int rank = BalootEngine.RankOf(card);
            string s = suit == 0 ? "s" : suit == 1 ? "h" : suit == 2 ? "c" : "d";
            string r;
            switch (rank)
            {
                case 5: r = "7"; break;
                case 6: r = "8"; break;
                case 7: r = "9"; break;
                case 8: r = "10"; break;
                case 9: r = "j"; break;
                case 10: r = "q"; break;
                case 11: r = "k"; break;
                case 12: r = "a"; break;
                default: return "";
            }
            return "Art/cards/" + s + r;
        }

        private static string RankLabel(int card)
        {
            switch (BalootEngine.RankOf(card))
            {
                case 9: return "J";
                case 10: return "Q";
                case 11: return "K";
                case 12: return "A";
                default: return BalootEngine.RankOf(card).ToString();
            }
        }

        private static int SuitOrder(int card, int trump)
        {
            int suit = BalootEngine.SuitOf(card);
            if (suit == trump) return -1;
            return suit;
        }
    }
}
