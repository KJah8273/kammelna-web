using System;
using System.IO;

namespace Kammelna
{
    /// <summary>
    /// Offline Baloot reconstruction for the Kammelna 3.10.1 WebGL port.
    ///
    /// The card domain, rank tables, score tables, 152 target and several native
    /// arithmetic paths originate in the earlier 3.10.1 recovery. The card and
    /// project tables were rechecked against the original ARM64 library, with
    /// matching metadata. Cpp2IL text confirms selected method structure but is
    /// incomplete and cannot establish full native behavior. Auction policy,
    /// AI tie-breaking, declaration choice and orchestration remain a documented
    /// reconstruction. See RecoveryReports/gameplay-provenance.md.
    ///
    /// Cards are encoded as rank + 13 * suit (rank 5 = seven ... rank 12 = ace),
    /// exactly like Card.AsInt in the recovered assembly.  Seats are zero based;
    /// team 0 is seats 0/2 and team 1 is seats 1/3.
    /// </summary>
    public sealed class BalootEngine
    {
        public const int PhaseBidding = 0;
        public const int PhasePlaying = 1;
        public const int PhaseTrickReview = 2;
        public const int PhaseRoundReview = 3;
        public const int PhaseGameOver = 4;

        public const int BidPass = 0;
        public const int BidSun = 1;
        public const int BidHokom = 2;
        public const int BidAshkal = 3;

        public const int ModeNotDetermined = 0;
        public const int ModeSun = 1;
        public const int ModeHokom = 2;
        public const int ModeAshkal = 3;

        public const int WinningScore = 152;

        // Verified by tools/verify-original.py against the matching 3.10.1 ARM64
        // ELF. See RecoveryReports/native-verification.json for addresses,
        // extracted values, binary/metadata hashes and verification limits.
        private static readonly int[] NormalRank = { 1, 2, 3, 7, 4, 5, 6, 8 };
        private static readonly int[] HokomRank = { 9, 10, 15, 13, 16, 11, 12, 14 };
        private static readonly int[] NormalPoints = { 10, 2, 3, 4, 11 };
        private static readonly int[] HokomPoints = { 0, 0, 14, 10, 20, 3, 4, 11 };
        private static readonly int[] Abnat = { 20, 50, 100, 400 };

        [Serializable]
        public sealed class State
        {
            public uint rng;
            public int phase, turn, human, dealer, mode, trump, floor, bidder, round, bidround, passes;
            public int[] hand = new int[32];
            public int[] count = new int[4];
            public int[] deck = new int[32];
            public int deckpos;
            public int[] trick = new int[4];
            public int[] trickplayer = new int[4];
            public int nt, tricks, leader, trickwinner;
            public int[] points = new int[2];
            public int[] taken = new int[2];
            public int[] score = new int[2];
            public int[] roundscore = new int[2];
            public int[] projectraw = new int[2];
            public int[] projectscore = new int[2];
            public int[] playerproject = new int[4];
            public int[] projectbest = new int[4];
            public int balootplayer, balootplayed, balootawarded, winner;
            public int[] played = new int[52];
            public int lastaction, lastactor, lastcard, lastbid, revision;
        }

        public State S { get; private set; }

        public BalootEngine(int seed = 20261206, int humanSeat = 0)
        {
            Init(seed, humanSeat);
        }

        // ------------------------------------------------------------------
        // Public view used by the renderer.
        // ------------------------------------------------------------------
        public int Phase => S.phase;
        public int Turn => S.turn;
        public int HumanSeat => S.human;
        public int Dealer => S.dealer;
        public int Mode => S.mode;
        public int Trump => S.trump;
        public int FloorCard => S.floor;
        public int Bidder => S.bidder;
        public int RoundNumber => S.round;
        public int BidRound => S.bidround;
        public int WinnerTeam => S.winner;
        public int TrickCount => S.nt;
        public int TricksDone => S.tricks;
        public int TrickWinner => S.trickwinner;
        public int BalootPlayer => S.balootplayer;
        public bool BalootAwarded => S.balootawarded != 0;
        public int LastAction => S.lastaction;
        public int LastActor => S.lastactor;
        public int LastCard => S.lastcard;
        public int LastBid => S.lastbid;
        public int Revision => S.revision;

        public bool IsHumanTurn =>
            (S.phase == PhaseBidding || S.phase == PhasePlaying) && S.turn == S.human;

        public bool IsOver => S.phase == PhaseGameOver;

        public static int TeamOf(int seat) => seat & 1;
        public static int NextSeat(int seat) => (seat + 1) & 3;
        public static bool ValidSeat(int seat) => seat >= 0 && seat <= 3;
        public static bool ValidCard(int card) => card >= 0 && card < 52 && (card % 13) >= 5;
        public static int SuitOf(int card) => card / 13;
        public static int RankOf(int card) => card % 13;

        public int HandCount(int player) => ValidSeat(player) ? S.count[player] : 0;
        public int HandCard(int player, int index) =>
            ValidSeat(player) && index >= 0 && index < S.count[player] ? S.hand[player * 8 + index] : -1;
        public int TrickCard(int index) => index >= 0 && index < S.nt ? S.trick[index] : -1;
        public int TrickPlayer(int index) => index >= 0 && index < S.nt ? S.trickplayer[index] : -1;
        public int Score(int team) => team == 0 || team == 1 ? S.score[team] : 0;
        public int RoundScore(int team) => team == 0 || team == 1 ? S.roundscore[team] : 0;
        public int RoundPoints(int team) => team == 0 || team == 1 ? S.points[team] : 0;
        public int Taken(int team) => team == 0 || team == 1 ? S.taken[team] : 0;
        public int ProjectScore(int team) => team == 0 || team == 1 ? S.projectscore[team] : 0;
        public int PlayerProjects(int seat) => ValidSeat(seat) ? S.playerproject[seat] : 0;

        public static int RankValue(int rank, int mode)
        {
            int i = rank - 5;
            return i >= 0 && i < 8 ? (mode == ModeHokom ? HokomRank[i] : NormalRank[i]) : 0;
        }

        public static int CardPoints(int rank, int mode)
        {
            if (mode == ModeHokom)
            {
                int i = rank - 5;
                return i >= 0 && i < 8 ? HokomPoints[i] : 0;
            }
            else
            {
                int i = rank - 8;
                return i >= 0 && i < 5 ? NormalPoints[i] : 0;
            }
        }

        public int CardSuit(int card) => SuitOf(card);
        public int CardRank(int card) => RankOf(card);

        public static string SuitNameAr(int suit)
        {
            switch (suit)
            {
                case 0: return "بستوني";
                case 1: return "كبة";
                case 2: return "سباتي";
                case 3: return "ديناري";
                default: return "";
            }
        }

        public static string SuitGlyph(int suit)
        {
            switch (suit)
            {
                case 0: return "\u2660";
                case 1: return "\u2665";
                case 2: return "\u2663";
                case 3: return "\u2666";
                default: return "";
            }
        }

        public static string ContractNameAr(int mode)
        {
            switch (mode)
            {
                case ModeSun: return "صن";
                case ModeHokom: return "حكم";
                case ModeAshkal: return "أشكال";
                default: return "غير محدد";
            }
        }

        // ------------------------------------------------------------------
        // Engine.
        // ------------------------------------------------------------------
        public void Init(int seed, int humanSeat)
        {
            if (humanSeat < -1 || humanSeat > 3) throw new ArgumentOutOfRangeException(nameof(humanSeat));
            S = new State();
            S.rng = (uint)seed;
            if (S.rng == 0) S.rng = 0x4B414D4D;
            S.human = humanSeat;
            S.dealer = 3;
            S.winner = -1;
            StartRound();
        }

        private static int Next(int p) => (p + 1) & 3;
        private static int Team(int p) => p & 1;

        private uint Random32()
        {
            uint x = S.rng;
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            S.rng = x;
            return x;
        }

        private uint Bounded(uint n)
        {
            uint x, lim = (0u - n) % n;
            do { x = Random32(); } while (x < lim);
            return x % n;
        }

        private int Strength(int card)
        {
            int rank = RankOf(card);
            return S.mode == ModeHokom && SuitOf(card) == S.trump
                ? RankValue(rank, ModeHokom)
                : RankValue(rank, ModeSun);
        }

        private int Points(int card)
        {
            int rank = RankOf(card);
            return S.mode == ModeHokom && SuitOf(card) == S.trump
                ? CardPoints(rank, ModeHokom)
                : CardPoints(rank, ModeSun);
        }

        private bool Has(int player, int card)
        {
            for (int i = 0; i < S.count[player]; i++)
                if (S.hand[player * 8 + i] == card) return true;
            return false;
        }

        private bool HasSuit(int player, int suit)
        {
            for (int i = 0; i < S.count[player]; i++)
                if (SuitOf(S.hand[player * 8 + i]) == suit) return true;
            return false;
        }

        private void SortHand(int player)
        {
            int b = player * 8;
            for (int i = 1; i < S.count[player]; i++)
            {
                int c = S.hand[b + i], j = i;
                while (j > 0 && S.hand[b + j - 1] > c)
                {
                    S.hand[b + j] = S.hand[b + j - 1];
                    j--;
                }
                S.hand[b + j] = c;
            }
        }

        private void Event(int kind, int actor, int card)
        {
            S.lastaction = kind;
            S.lastactor = actor;
            S.lastcard = card;
            S.revision++;
        }

        private int WinningIndex()
        {
            if (S.nt == 0) return -1;
            int w = 0;
            int lead = SuitOf(S.trick[0]);
            for (int i = 1; i < S.nt; i++)
                if (Beats(S.trick[i], S.trick[w], lead)) w = i;
            return w;
        }

        /// <summary>
        /// Reconstructed open-Hokom trick precedence.  For trump-on-trump the
        /// recovered Hokom rank table is used; otherwise the Belote-like table.
        /// An off-suit card can never win.  On an exact strength tie the earlier
        /// card remains the winner, matching the recovered native loop.
        /// </summary>
        private bool Beats(int card, int current, int lead)
        {
            int s = SuitOf(card), old = SuitOf(current);
            if (s == old) return Strength(card) > Strength(current);
            if (S.mode == ModeHokom && s == S.trump) return true;
            if (S.mode == ModeHokom && old == S.trump) return false;
            return s == lead && old != lead;
        }

        /// <summary>
        /// Basic open-Hokom legality: follow suit; overtrump when trump is led if
        /// able; when void and an opponent is winning, cut/overcut if possible.
        /// Closed-Hokom / Ekkah variants are not implemented.
        /// </summary>
        private bool LegalFor(int player, int card)
        {
            if (!ValidSeat(player) || !ValidCard(card) || !Has(player, card)) return false;
            if (S.nt == 0) return true;

            int lead = SuitOf(S.trick[0]);
            int cs = SuitOf(card);
            int wi = WinningIndex();
            int wc = S.trick[wi];
            int wp = S.trickplayer[wi];

            if (HasSuit(player, lead))
            {
                if (cs != lead) return false;
                if (S.mode == ModeHokom && lead == S.trump)
                {
                    bool canOver = false;
                    for (int i = 0; i < S.count[player]; i++)
                    {
                        int c = S.hand[player * 8 + i];
                        if (SuitOf(c) == lead && Strength(c) > Strength(wc)) canOver = true;
                    }
                    if (canOver) return Strength(card) > Strength(wc);
                }
                return true;
            }

            if (S.mode != ModeHokom || !HasSuit(player, S.trump) || Team(player) == Team(wp))
                return true;

            if (SuitOf(wc) != S.trump) return cs == S.trump;

            bool canOvercut = false;
            for (int i = 0; i < S.count[player]; i++)
            {
                int c = S.hand[player * 8 + i];
                if (SuitOf(c) == S.trump && Strength(c) > Strength(wc)) canOvercut = true;
            }
            return !canOvercut || (cs == S.trump && Strength(card) > Strength(wc));
        }

        private struct Project
        {
            public int mask, kind, priority;
            public Project(int mask, int kind, int priority)
            {
                this.mask = mask;
                this.kind = kind;
                this.priority = priority;
            }
        }

        /// <summary>
        /// Automatic declaration discovery reconstructed from
        /// CheckProjectSira / CheckProject50 / CheckProject100 / CheckProject400.
        /// Enumerates every sequence/quartet and chooses a disjoint collection
        /// with the highest raw declaration value (ties by rank priority).
        /// </summary>
        private void DiscoverProjects(int player)
        {
            Project[] candidates = new Project[48];
            int n = 0;
            int[,] idx = new int[4, 13];
            int[] cnt = new int[13];
            for (int s = 0; s < 4; s++)
                for (int r = 0; r < 13; r++) idx[s, r] = -1;
            for (int r = 0; r < 13; r++) cnt[r] = 0;

            for (int i = 0; i < S.count[player]; i++)
            {
                int card = S.hand[player * 8 + i];
                idx[SuitOf(card), RankOf(card)] = i;
                cnt[RankOf(card)]++;
            }

            for (int r = 8; r <= 12; r++)
            {
                if (cnt[r] != 4) continue;
                int mask = 0;
                for (int s = 0; s < 4; s++) mask |= 1 << idx[s, r];
                int kind = (r == 12 && S.mode != ModeHokom) ? 3 : 2;
                candidates[n++] = new Project(mask, kind, Abnat[kind] * 1000 + r);
            }

            for (int s = 0; s < 4; s++)
            {
                for (int start = 5; start <= 10; start++)
                {
                    int mask = 0;
                    for (int r = start; r <= 12; r++)
                    {
                        if (idx[s, r] < 0) break;
                        mask |= 1 << idx[s, r];
                        int len = r - start + 1;
                        if (len >= 3 && len <= 5)
                        {
                            int kind = len - 3;
                            // A five-card 100 outranks a four-of-a-kind 100.
                            // Recovered CheckProject100 tries a sequence first;
                            // GEA Baloot section 5-2 also supports this priority.
                            int sequencePriority = kind == 2 ? 500 : 0;
                            candidates[n++] = new Project(mask, kind, Abnat[kind] * 1000 + sequencePriority + r);
                        }
                    }
                }
            }

            int[] dp = new int[256];
            int[] score = new int[256];
            int[] best = new int[256];
            for (int m = 0; m < 256; m++) { dp[m] = -1; score[m] = 0; best[m] = 0; }
            dp[0] = 0;
            for (int m = 0; m < 256; m++)
            {
                if (dp[m] < 0) continue;
                for (int j = 0; j < n; j++)
                {
                    if ((m & candidates[j].mask) != 0) continue;
                    int nm = m | candidates[j].mask;
                    int v = dp[m] + Abnat[candidates[j].kind];
                    int ds = Abnat[candidates[j].kind] / (S.mode == ModeHokom ? 10 : 5);
                    if (candidates[j].kind == 3) ds /= 2;
                    int pr = best[m] > candidates[j].priority ? best[m] : candidates[j].priority;
                    if (v > dp[nm] || (v == dp[nm] && pr > best[nm]))
                    {
                        dp[nm] = v;
                        score[nm] = score[m] + ds;
                        best[nm] = pr;
                    }
                }
            }

            int bm = 0;
            for (int m = 1; m < 256; m++)
            {
                if (dp[m] > dp[bm] || (dp[m] == dp[bm] && best[m] > best[bm])) bm = m;
            }

            S.playerproject[player] = score[bm];
            S.projectbest[player] = best[bm];
            S.projectraw[Team(player)] += dp[bm];
            S.projectscore[Team(player)] += score[bm];
        }

        private void Declarations()
        {
            S.projectraw[0] = S.projectraw[1] = 0;
            S.projectscore[0] = S.projectscore[1] = 0;
            S.balootplayer = -1;
            S.balootplayed = 0;
            S.balootawarded = 0;

            for (int p = 0; p < 4; p++)
            {
                DiscoverProjects(p);
                if (S.mode == ModeHokom &&
                    Has(p, 10 + 13 * S.trump) &&
                    Has(p, 11 + 13 * S.trump))
                {
                    S.balootplayer = p;
                }
            }

            int best = 0, owner = -1;
            for (int i = 1; i <= 4; i++)
            {
                int p = (S.dealer + i) & 3;
                if (S.projectbest[p] > best)
                {
                    best = S.projectbest[p];
                    owner = Team(p);
                }
            }

            if (owner >= 0)
            {
                S.projectraw[1 - owner] = 0;
                S.projectscore[1 - owner] = 0;
            }
        }

        private void ClearTrick()
        {
            S.nt = 0;
            S.trickwinner = -1;
            for (int i = 0; i < 4; i++)
            {
                S.trick[i] = -1;
                S.trickplayer[i] = -1;
            }
        }

        private void StartRound(bool newRound = true)
        {
            S.phase = PhaseBidding;
            S.mode = ModeNotDetermined;
            S.trump = -1;
            S.bidder = -1;
            S.bidround = 1;
            S.passes = 0;
            if (newRound) S.round++;
            S.tricks = 0;
            S.deckpos = 0;
            S.turn = Next(S.dealer);
            S.leader = S.turn;
            ClearTrick();
            S.balootplayer = -1;
            S.balootplayed = S.balootawarded = 0;

            for (int t = 0; t < 2; t++)
            {
                S.points[t] = S.taken[t] = S.roundscore[t] = 0;
                S.projectraw[t] = S.projectscore[t] = 0;
            }

            for (int p = 0; p < 4; p++)
            {
                S.count[p] = 0;
                S.playerproject[p] = S.projectbest[p] = 0;
                for (int i = 0; i < 8; i++) S.hand[p * 8 + i] = -1;
            }
            for (int c = 0; c < 52; c++) S.played[c] = 0;

            int n = 0;
            for (int s = 0; s < 4; s++)
                for (int r = 5; r < 13; r++)
                    S.deck[n++] = r + 13 * s;

            for (int i = 31; i > 0; i--)
            {
                int j = (int)Bounded((uint)i + 1);
                int v = S.deck[i];
                S.deck[i] = S.deck[j];
                S.deck[j] = v;
            }

            for (int p = 0; p < 4; p++)
            {
                for (int i = 0; i < 5; i++)
                    S.hand[p * 8 + S.count[p]++] = S.deck[S.deckpos++];
                SortHand(p);
            }

            S.floor = S.deck[S.deckpos++];
            S.lastbid = -1;
            Event(0, S.dealer, S.floor);
        }

        private void FinishBid(int mode, int suit)
        {
            S.mode = mode;
            S.trump = mode == ModeHokom ? suit : -1;
            S.bidder = S.turn;
            int recipient = mode == ModeAshkal ? (S.bidder + 2) & 3 : S.bidder;
            S.hand[recipient * 8 + S.count[recipient]++] = S.floor;

            for (int p = 0; p < 4; p++)
            {
                while (S.count[p] < 8)
                    S.hand[p * 8 + S.count[p]++] = S.deck[S.deckpos++];
                SortHand(p);
            }

            Declarations();
            S.phase = PhasePlaying;
            S.turn = Next(S.dealer);
            S.leader = S.turn;
            S.lastbid = mode;
            Event(2, S.bidder, S.floor);
        }

        public int BidMask()
        {
            if (S.phase != PhaseBidding) return 0;
            int mask = 1 | 2 | 4;
            if (S.bidround == 1 && (S.turn == S.dealer || Next(S.turn) == S.dealer)) mask |= 8;
            return mask;
        }

        public int BidSuitMask()
        {
            if (S.phase != PhaseBidding) return 0;
            int s = SuitOf(S.floor);
            return S.bidround == 1 ? 1 << s : 15 ^ (1 << s);
        }

        public bool Bid(int action, int suit)
        {
            if (S.phase != PhaseBidding || action < 0 || action > 3) return false;
            if ((BidMask() & (1 << action)) == 0) return false;
            if (action == BidHokom && (suit < 0 || suit > 3 || (BidSuitMask() & (1 << suit)) == 0))
                return false;

            if (action != BidPass)
            {
                FinishBid(action, suit);
                return true;
            }

            int actor = S.turn;
            S.passes++;
            S.lastbid = 0;
            Event(1, actor, -1);

            if (S.passes == 4)
            {
                if (S.bidround == 1)
                {
                    S.bidround = 2;
                    S.passes = 0;
                    S.turn = Next(S.dealer);
                }
                else
                {
                    S.dealer = Next(S.dealer);
                    StartRound(false);
                }
            }
            else
            {
                S.turn = Next(S.turn);
            }
            return true;
        }

        public bool IsLegal(int card) => S.phase == PhasePlaying && LegalFor(S.turn, card);

        public bool PlayCard(int card)
        {
            if (!IsLegal(card)) return false;

            int p = S.turn;
            int pos = -1;
            int b = p * 8;
            for (int i = 0; i < S.count[p]; i++)
                if (S.hand[b + i] == card) { pos = i; break; }
            if (pos < 0) return false;

            for (int i = pos; i + 1 < S.count[p]; i++)
                S.hand[b + i] = S.hand[b + i + 1];
            S.hand[b + --S.count[p]] = -1;

            S.trick[S.nt] = card;
            S.trickplayer[S.nt] = p;
            S.nt++;
            S.played[card] = 1;

            if (p == S.balootplayer && SuitOf(card) == S.trump)
            {
                if (RankOf(card) == 10) S.balootplayed |= 1;
                if (RankOf(card) == 11) S.balootplayed |= 2;
            }

            int wi = WinningIndex();
            S.trickwinner = S.trickplayer[wi];
            Event(3, p, card);

            if (S.nt == 4) S.phase = PhaseTrickReview;
            else S.turn = Next(p);
            return true;
        }

        private static int RoundEven(int value, int divisor)
        {
            int q = value / divisor;
            int r = value % divisor;
            int sign = r < 0 ? -1 : 1;
            if (r < 0) r = -r;
            if (r * 2 > divisor || (r * 2 == divisor && q % 2 != 0)) q += sign;
            return q;
        }

        private void FinishRound()
        {
            // Reconstructed OnEndRound arithmetic. Use the declaration's actual
            // match-point value throughout: the Sun four-aces project is worth
            // 40, despite its traditional raw name/value of 400 (GEA rules,
            // section 6). Dividing that raw name by five would award 80.
            int bt = Team(S.bidder);
            int[] raw = new int[2];
            int[] baloot = new int[2];
            int total = S.mode == ModeHokom ? 16 : 26;
            int kaboot = S.mode == ModeHokom ? 25 : 44;
            int div = S.mode == ModeHokom ? 10 : 5;

            if (S.balootplayer >= 0 && S.balootplayed == 3)
            {
                baloot[Team(S.balootplayer)] = 2;
                S.balootawarded = 1;
            }

            for (int t = 0; t < 2; t++)
                raw[t] = S.points[t] + S.projectscore[t] * div + baloot[t] * 10;

            int r0 = raw[0] % 10, r1 = raw[1] % 10;
            if (r0 >= 6 && r1 >= 6)
                raw[1 - bt] -= bt == 0 ? r0 : r1;

            for (int t = 0; t < 2; t++)
            {
                S.roundscore[t] = S.taken[t] == 8
                    ? kaboot + S.projectscore[t] + baloot[t]
                    : RoundEven(raw[t] - (S.mode == ModeHokom ? 1 : 0), div);
            }

            int winner = raw[0] > raw[1] ? 0 : raw[1] > raw[0] ? 1 : bt;

            if (winner != bt)
            {
                S.roundscore[winner] =
                    (S.taken[winner] == 8 ? kaboot : total) +
                    S.projectscore[winner] + baloot[winner];
                S.roundscore[1 - winner] = baloot[1 - winner];
            }

            for (int t = 0; t < 2; t++) S.score[t] += S.roundscore[t];
            S.phase = PhaseRoundReview;
            Event(5, S.bidder, -1);
        }

        private void ResolveTrick()
        {
            int p = S.trickwinner;
            int t = Team(p);
            int v = 0;
            for (int i = 0; i < 4; i++) v += Points(S.trick[i]);
            S.points[t] += v;
            S.taken[t]++;
            S.tricks++;
            S.turn = p;
            S.leader = p;

            if (S.tricks == 8)
            {
                S.points[t] += 10;
                FinishRound();
                return;
            }

            ClearTrick();
            S.phase = PhasePlaying;
            Event(4, p, -1);
        }

        // ------------------------------------------------------------------
        // Deterministic reconstructed bots.  They only inspect their own hand,
        // the exposed floor card, played cards and the current trick.
        // ------------------------------------------------------------------
        private int MinCard(int[] a, int n, int suit)
        {
            int best = -1;
            for (int i = 0; i < n; i++)
            {
                if (suit >= 0 && SuitOf(a[i]) != suit) continue;
                if (best < 0 || Strength(a[i]) < Strength(best) ||
                    (Strength(a[i]) == Strength(best) && a[i] < best)) best = a[i];
            }
            if (best < 0 && suit >= 0) return MinCard(a, n, -1);
            return best;
        }

        public int BotCard()
        {
            if (S.phase != PhasePlaying) return -1;
            int[] a = new int[8];
            int n = 0, p = S.turn;
            for (int i = 0; i < S.count[p]; i++)
            {
                int c = S.hand[p * 8 + i];
                if (LegalFor(p, c)) a[n++] = c;
            }
            if (n == 0) return -1;

            if (S.nt > 0)
            {
                int wi = WinningIndex();
                int wc = S.trick[wi];
                int wp = S.trickplayer[wi];
                int lead = SuitOf(S.trick[0]);

                if (Team(wp) != Team(p))
                {
                    int[] wins = new int[8];
                    int nw = 0;
                    for (int i = 0; i < n; i++)
                        if (Beats(a[i], wc, lead)) wins[nw++] = a[i];
                    if (nw > 0) return MinCard(wins, nw, -1);
                }
                else if (S.nt == 3)
                {
                    int best = a[0];
                    for (int i = 1; i < n; i++)
                        if (Points(a[i]) > Points(best)) best = a[i];
                    return best;
                }
                return MinCard(a, n, lead);
            }

            for (int i = 0; i < n; i++)
            {
                int c = a[i], s = SuitOf(c);
                bool master = true;
                for (int r = 5; r <= 12; r++)
                {
                    int other = r + 13 * s;
                    if (S.played[other] == 0 && !Has(p, other) && Strength(other) > Strength(c))
                        master = false;
                }
                if (master && Points(c) >= 10) return c;
            }

            int high = a[0];
            for (int i = 1; i < n; i++)
                if (Strength(a[i]) > Strength(high)) high = a[i];
            return MinCard(a, n, SuitOf(high));
        }

        private bool NativeHokomFirst()
        {
            int suit = SuitOf(S.floor);
            int n = 1;
            int bits = 1 << RankOf(S.floor);
            int prod = 1, off = 0, p = S.turn;

            for (int i = 0; i < S.count[p]; i++)
            {
                int c = S.hand[p * 8 + i], r = RankOf(c);
                if (SuitOf(c) == suit) { n++; bits |= 1 << r; }
                if (SuitOf(c) == suit && r != 5 && r != 6)
                    prod *= CardPoints(r, ModeHokom);
                else
                    off += CardPoints(r, ModeSun);
            }
            prod *= CardPoints(RankOf(S.floor), ModeHokom);

            if (prod >= 80 && n >= 3 && (bits & (1 << 9)) != 0 && off >= 0) return true;
            if (n < 3) return false;
            if ((bits & (1 << 7)) != 0 && (bits & (1 << 8)) != 0 && (bits & (1 << 12)) != 0) return true;
            return n == 4 && (bits & ((1 << 7) | (1 << 9))) != 0;
        }

        private bool BotHokomSecond(int suit)
        {
            int n = 0, bits = 0, prod = 1, p = S.turn;
            for (int i = 0; i < S.count[p]; i++)
            {
                int c = S.hand[p * 8 + i], r = RankOf(c);
                if (SuitOf(c) == suit)
                {
                    n++;
                    bits |= 1 << r;
                    if (r > 6) prod *= CardPoints(r, ModeHokom);
                }
            }

            // Recovered CheckIfAiCouldBuyHokom2 only accumulates a candidate
            // suit's product when its group contains an ace. Its final predicate
            // has no off-suit >= 10 requirement and tests exactly four cards in
            // the last branch. BotSuit's ranking remains reconstructed.
            return (n >= 3 && prod >= 80 && (bits & (1 << 9)) != 0 && (bits & (1 << 12)) != 0)
                || (n >= 3 && (bits & (1 << 7)) != 0 && (bits & (1 << 8)) != 0 && (bits & (1 << 12)) != 0)
                || (n == 4 && (bits & ((1 << 7) | (1 << 9))) != 0);
        }

        private bool BotSun()
        {
            int p = S.turn, aces = 0, tens = 0, raw = 0;
            for (int i = 0; i < S.count[p] + 1; i++)
            {
                int c = i == S.count[p] ? S.floor : S.hand[p * 8 + i];
                int r = RankOf(c);
                raw += CardPoints(r, ModeSun);
                if (r == 12) aces++;
                if (r == 8) tens++;
            }
            return aces >= 3 || (aces >= 2 && tens >= 1 && raw >= 38);
        }

        public int BotSuit()
        {
            if (S.phase != PhaseBidding) return -1;
            int mask = BidSuitMask(), best = -1, bv = -1;
            for (int s = 0; s < 4; s++)
            {
                if ((mask & (1 << s)) == 0) continue;
                int v = 0;
                for (int i = 0; i < S.count[S.turn]; i++)
                {
                    int c = S.hand[S.turn * 8 + i];
                    if (SuitOf(c) == s) v += CardPoints(RankOf(c), ModeHokom) + 5;
                }
                if (S.bidround == 1) v += CardPoints(RankOf(S.floor), ModeHokom) + 5;
                if (v > bv) { bv = v; best = s; }
            }
            return best;
        }

        public int BotBid()
        {
            if (S.phase != PhaseBidding) return -1;
            if (BotSun()) return BidSun;
            int s = BotSuit();
            if (s >= 0 && (S.bidround == 1 ? NativeHokomFirst() : BotHokomSecond(s)))
                return BidHokom;
            return BidPass;
        }

        /// <summary>
        /// One bot action or one review transition.  Never chooses an action on
        /// the human seat.  Returns false when the caller must wait for input or
        /// when the game is over.
        /// </summary>
        public bool Advance()
        {
            if (S.phase == PhaseTrickReview)
            {
                ResolveTrick();
                return true;
            }

            if (S.phase == PhaseRoundReview)
            {
                if (S.score[0] >= WinningScore || S.score[1] >= WinningScore)
                {
                    S.winner = S.score[0] > S.score[1] ? 0 :
                        S.score[1] > S.score[0] ? 1 : Team(S.bidder);
                    S.phase = PhaseGameOver;
                    Event(6, -1, -1);
                }
                else
                {
                    S.dealer = Next(S.dealer);
                    StartRound();
                }
                return true;
            }

            if (S.turn == S.human || S.phase == PhaseGameOver) return false;

            if (S.phase == PhaseBidding)
            {
                int action = BotBid();
                int suit = -1;
                if (action == BidHokom)
                {
                    suit = BotSuit();
                    if (suit < 0 || (BidSuitMask() & (1 << suit)) == 0) action = BidPass;
                }
                if ((BidMask() & (1 << action)) == 0) action = BidPass;
                return Bid(action, suit);
            }

            if (S.phase == PhasePlaying)
            {
                int c = BotCard();
                return c >= 0 && PlayCard(c);
            }

            return false;
        }

        // ------------------------------------------------------------------
        // Save format.  A versioned, checksummed, fixed-layout binary blob keeps
        // the exact deterministic state (including the shuffled deck) across a
        // browser reload.  It is local save data, not a network protocol.
        // ------------------------------------------------------------------
        private const uint SaveMagic = 0x4B4D424C; // "KMBL"
        private const int SaveVersion = 1;

        public string SaveToString()
        {
            using (MemoryStream ms = new MemoryStream())
            {
                using (BinaryWriter bw = new BinaryWriter(ms))
                {
                    bw.Write(SaveMagic);
                    bw.Write(SaveVersion);
                    bw.Write(S.rng);
                    bw.Write(S.phase); bw.Write(S.turn); bw.Write(S.human); bw.Write(S.dealer);
                    bw.Write(S.mode); bw.Write(S.trump); bw.Write(S.floor); bw.Write(S.bidder);
                    bw.Write(S.round); bw.Write(S.bidround); bw.Write(S.passes);
                    WriteArray(bw, S.hand); WriteArray(bw, S.count); WriteArray(bw, S.deck);
                    bw.Write(S.deckpos);
                    WriteArray(bw, S.trick); WriteArray(bw, S.trickplayer);
                    bw.Write(S.nt); bw.Write(S.tricks); bw.Write(S.leader); bw.Write(S.trickwinner);
                    WriteArray(bw, S.points); WriteArray(bw, S.taken); WriteArray(bw, S.score); WriteArray(bw, S.roundscore);
                    WriteArray(bw, S.projectraw); WriteArray(bw, S.projectscore);
                    WriteArray(bw, S.playerproject); WriteArray(bw, S.projectbest);
                    bw.Write(S.balootplayer); bw.Write(S.balootplayed); bw.Write(S.balootawarded); bw.Write(S.winner);
                    WriteArray(bw, S.played);
                    bw.Write(S.lastaction); bw.Write(S.lastactor); bw.Write(S.lastcard);
                    bw.Write(S.lastbid); bw.Write(S.revision);
                    bw.Flush();
                }

                byte[] payload = ms.ToArray();
                uint hash = Fnv(payload);
                using (MemoryStream output = new MemoryStream())
                {
                    using (BinaryWriter bw = new BinaryWriter(output))
                    {
                        bw.Write(payload);
                        bw.Write(hash);
                    }
                    return Convert.ToBase64String(output.ToArray());
                }
            }
        }

        public static BalootEngine FromSaveString(string base64)
        {
            if (string.IsNullOrEmpty(base64)) return null;
            byte[] bytes;
            try { bytes = Convert.FromBase64String(base64); }
            catch { return null; }
            if (bytes.Length < 16) return null;

            int payloadLength = bytes.Length - 4;
            uint expected = BitConverter.ToUInt32(bytes, payloadLength);
            uint actual = Fnv(bytes, payloadLength);
            if (expected != actual) return null;

            try
            {
                using (MemoryStream ms = new MemoryStream(bytes, 0, payloadLength, false))
                using (BinaryReader br = new BinaryReader(ms))
                {
                    if (br.ReadUInt32() != SaveMagic) return null;
                    if (br.ReadInt32() != SaveVersion) return null;

                    BalootEngine engine = new BalootEngine();
                    State s = engine.S;
                    s.rng = br.ReadUInt32();
                    s.phase = br.ReadInt32(); s.turn = br.ReadInt32(); s.human = br.ReadInt32(); s.dealer = br.ReadInt32();
                    s.mode = br.ReadInt32(); s.trump = br.ReadInt32(); s.floor = br.ReadInt32(); s.bidder = br.ReadInt32();
                    s.round = br.ReadInt32(); s.bidround = br.ReadInt32(); s.passes = br.ReadInt32();
                    ReadArray(br, s.hand); ReadArray(br, s.count); ReadArray(br, s.deck);
                    s.deckpos = br.ReadInt32();
                    ReadArray(br, s.trick); ReadArray(br, s.trickplayer);
                    s.nt = br.ReadInt32(); s.tricks = br.ReadInt32(); s.leader = br.ReadInt32(); s.trickwinner = br.ReadInt32();
                    ReadArray(br, s.points); ReadArray(br, s.taken); ReadArray(br, s.score); ReadArray(br, s.roundscore);
                    ReadArray(br, s.projectraw); ReadArray(br, s.projectscore);
                    ReadArray(br, s.playerproject); ReadArray(br, s.projectbest);
                    s.balootplayer = br.ReadInt32(); s.balootplayed = br.ReadInt32();
                    s.balootawarded = br.ReadInt32(); s.winner = br.ReadInt32();
                    ReadArray(br, s.played);
                    s.lastaction = br.ReadInt32(); s.lastactor = br.ReadInt32(); s.lastcard = br.ReadInt32();
                    s.lastbid = br.ReadInt32(); s.revision = br.ReadInt32();

                    if (ms.Position != ms.Length) return null;
                    if (!engine.Validate()) return null;
                    return engine;
                }
            }
            catch
            {
                return null;
            }
        }

        private static void WriteArray(BinaryWriter bw, int[] values)
        {
            for (int i = 0; i < values.Length; i++) bw.Write(values[i]);
        }

        private static void ReadArray(BinaryReader br, int[] values)
        {
            for (int i = 0; i < values.Length; i++) values[i] = br.ReadInt32();
        }

        private static uint Fnv(byte[] data) => Fnv(data, data.Length);

        private static uint Fnv(byte[] data, int count)
        {
            uint h = 2166136261u;
            for (int i = 0; i < count; i++) h = (h ^ data[i]) * 16777619u;
            return h;
        }

        /// <summary>
        /// Card conservation, hand bounds, phase/turn consistency and raw-point
        /// totals.  Used as a regression guard in tests and after loading a save.
        /// </summary>
        public bool Validate()
        {
            if (S == null) return false;
            if (!ArrayLength(S.hand, 32) || !ArrayLength(S.count, 4) || !ArrayLength(S.deck, 32) ||
                !ArrayLength(S.trick, 4) || !ArrayLength(S.trickplayer, 4) || !ArrayLength(S.played, 52) ||
                !ArrayLength(S.points, 2) || !ArrayLength(S.taken, 2) || !ArrayLength(S.score, 2) ||
                !ArrayLength(S.roundscore, 2) || !ArrayLength(S.projectraw, 2) || !ArrayLength(S.projectscore, 2) ||
                !ArrayLength(S.playerproject, 4) || !ArrayLength(S.projectbest, 4)) return false;
            if (S.phase < PhaseBidding || S.phase > PhaseGameOver) return false;
            if (!ValidSeat(S.turn) || !ValidSeat(S.dealer) || !ValidSeat(S.leader)) return false;
            if (S.human < -1 || S.human > 3) return false;
            if (S.nt < 0 || S.nt > 4) return false;
            if (S.bidround < 1 || S.bidround > 2) return false;
            if (S.passes < 0 || S.passes > 3 || S.tricks < 0 || S.tricks > 8) return false;
            // Xorshift's zero state never advances and can hang a later shuffle.
            if (S.rng == 0 || S.round < 1) return false;
            if (S.balootplayer < -1 || S.balootplayer > 3 || S.balootplayed < 0 || S.balootplayed > 3 ||
                S.balootawarded < 0 || S.balootawarded > 1) return false;
            if (S.balootplayer == -1 && (S.balootplayed != 0 || S.balootawarded != 0)) return false;

            for (int t = 0; t < 2; t++)
            {
                if (S.points[t] < 0 || S.taken[t] < 0 || S.taken[t] > 8 || S.score[t] < 0 ||
                    S.roundscore[t] < 0 || S.projectraw[t] < 0 || S.projectscore[t] < 0) return false;
            }
            if (S.taken[0] + S.taken[1] != S.tricks) return false;

            bool[] deckSeen = new bool[52];
            for (int i = 0; i < 32; i++)
            {
                int card = S.deck[i];
                if (!ValidCard(card) || deckSeen[card]) return false;
                deckSeen[card] = true;
            }
            if (S.floor != S.deck[20]) return false;

            bool[] seen = new bool[52];
            int played = 0;
            for (int c = 0; c < 52; c++)
            {
                if (S.played[c] < 0 || S.played[c] > 1) return false;
                if (S.played[c] != 0)
                {
                    if (!ValidCard(c)) return false;
                    played++;
                }
                seen[c] = S.played[c] != 0;
            }

            int n = 0;
            for (int p = 0; p < 4; p++)
            {
                if (S.count[p] < 0 || S.count[p] > 8) return false;
                for (int i = 0; i < S.count[p]; i++)
                {
                    int c = S.hand[p * 8 + i];
                    if (!ValidCard(c) || seen[c]) return false;
                    seen[c] = true;
                    n++;
                }
            }

            if (S.phase == PhaseBidding)
            {
                if (S.mode != ModeNotDetermined || S.trump != -1 || S.bidder != -1 || S.winner != -1 ||
                    S.nt != 0 || S.tricks != 0 || S.trickwinner != -1 || S.leader != Next(S.dealer) ||
                    S.turn != ((S.leader + S.passes) & 3)) return false;
                for (int p = 0; p < 4; p++) if (S.count[p] != 5) return false;
                if (n != 20 || played != 0 || S.deckpos != 21) return false;
                if (!ValidCard(S.floor) || seen[S.floor]) return false;
                seen[S.floor] = true;
                n++;
                for (int i = S.deckpos; i < 32; i++)
                {
                    int c = S.deck[i];
                    if (!ValidCard(c) || seen[c]) return false;
                    seen[c] = true;
                    n++;
                }
                return n == 32;
            }

            if (n + played != 32) return false;
            if (S.mode < ModeSun || S.mode > ModeAshkal) return false;
            if (!ValidSeat(S.bidder) || S.deckpos != 32) return false;
            if (S.mode == ModeHokom ? S.trump < 0 || S.trump > 3 : S.trump != -1) return false;

            bool roundEnded = S.phase == PhaseRoundReview || S.phase == PhaseGameOver;
            if (S.phase == PhasePlaying && (S.nt >= 4 || S.tricks >= 8)) return false;
            if (S.phase == PhaseTrickReview && (S.nt != 4 || S.tricks >= 8)) return false;
            if (roundEnded && (S.nt != 4 || S.tricks != 8)) return false;

            bool[] trickSeen = new bool[52];
            bool[] trickSeats = new bool[4];
            for (int i = 0; i < S.nt; i++)
            {
                int card = S.trick[i], player = S.trickplayer[i];
                if (!ValidCard(card) || !ValidSeat(player) || S.played[card] != 1 ||
                    trickSeen[card] || trickSeats[player]) return false;
                if (i > 0 && player != Next(S.trickplayer[i - 1])) return false;
                trickSeen[card] = true;
                trickSeats[player] = true;
            }
            if (S.nt == 0)
            {
                if (S.trickwinner != -1 || S.turn != S.leader) return false;
            }
            else
            {
                if (S.trickwinner != S.trickplayer[WinningIndex()]) return false;
                if (!roundEnded && S.trickplayer[0] != S.leader) return false;
                if (S.phase == PhasePlaying && S.turn != Next(S.trickplayer[S.nt - 1])) return false;
                if (S.phase == PhaseTrickReview && S.turn != S.trickplayer[3]) return false;
                if (roundEnded && (S.turn != S.trickwinner || S.leader != S.trickwinner)) return false;
            }

            for (int p = 0; p < 4; p++)
            {
                int expectedCount = roundEnded ? 0 : 8 - S.tricks - (trickSeats[p] ? 1 : 0);
                if (S.count[p] != expectedCount) return false;
            }

            int current = roundEnded ? 0 : S.nt;
            if (played != S.tricks * 4 + current) return false;

            if (roundEnded)
            {
                if (S.points[0] + S.points[1] != (S.mode == ModeHokom ? 162 : 130)) return false;
            }
            if (S.phase == PhaseGameOver)
            {
                if (S.score[0] < WinningScore && S.score[1] < WinningScore) return false;
                int expectedWinner = S.score[0] > S.score[1] ? 0 : S.score[1] > S.score[0] ? 1 : Team(S.bidder);
                if (S.winner != expectedWinner) return false;
            }
            else if (S.winner != -1) return false;

            if (S.phase == PhasePlaying)
            {
                bool found = false;
                for (int i = 0; i < S.count[S.turn]; i++)
                {
                    if (LegalFor(S.turn, S.hand[S.turn * 8 + i])) { found = true; break; }
                }
                if (!found) return false;
            }

            return true;
        }

        private static bool ArrayLength(int[] values, int expected) => values != null && values.Length == expected;

        public string DebugSummary()
        {
            return string.Format(
                "phase={0} turn={1} dealer={2} mode={3} trump={4} round={5} bidround={6} " +
                "score={7}:{8} roundScore={9}:{10} points={11}:{12} taken={13}:{14} rev={15}",
                S.phase, S.turn, S.dealer, S.mode, S.trump, S.round, S.bidround,
                S.score[0], S.score[1], S.roundscore[0], S.roundscore[1],
                S.points[0], S.points[1], S.taken[0], S.taken[1], S.revision);
        }
    }
}
