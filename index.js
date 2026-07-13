const { 
    Client, 
    GatewayIntentBits, 
    ActionRowBuilder, 
    ButtonBuilder, 
    ButtonStyle, 
    EmbedBuilder, 
    StringSelectMenuBuilder, 
    StringSelectMenuOptionBuilder, 
    UserSelectMenuBuilder, // Thêm menu chọn người chơi chuyên nghiệp
    MessageFlags, 
    ModalBuilder, 
    TextInputBuilder, 
    TextInputStyle 
} = require('discord.js');

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages] });

// Hệ thống dữ liệu Rank ảo
let leaderboards = {}; 

let game = {
    isRegistering: false, isPlaying: false, players: [], deck: [], currentPlayerIndex: 0, turnsLeft: 1, interval: null, actionLog: 'Trận đấu bắt đầu!',
    pendingFavor: null, playerMessages: {} 
};

function initGameDeck() {
    let raw = [
        'Attack ⚔️', 'Attack ⚔️', 'Attack ⚔️', 'Skip ⏭️', 'Skip ⏭️', 'Skip ⏭️',
        'See the Future 🔮', 'See the Future 🔮', 'Shuffle 🔀', 'Shuffle 🔀', 'Favor 🤝', 'Favor 🤝',
        'Taco Cat 🌮', 'Taco Cat 🌮', 'Taco Cat 🌮', 'Beard Cat 🧔', 'Beard Cat 🧔', 'Beard Cat 🧔',
        'Rainbow Cat 🌈', 'Rainbow Cat 🌈', 'Rainbow Cat 🌈'
    ];
    raw = raw.sort(() => Math.random() - 0.5);

    game.players.forEach(p => {
        p.hand = ['Defuse 🟢', raw.pop(), raw.pop(), raw.pop()]; 
    });

    const bombCount = game.players.length - 1;
    for (let i = 0; i < bombCount; i++) raw.push('EXPLODING KITTEN 💣');
    
    game.deck = raw.sort(() => Math.random() - 0.5);
    game.currentPlayerIndex = 0; game.turnsLeft = 1; game.pendingFavor = null; game.playerMessages = {};
    game.actionLog = 'Trận đấu bắt đầu! Hãy bấm Rút Bài hoặc Đánh bài để đồng bộ kho bài ẩn.';
}

function drawBoard() {
    const activePlayer = game.players[game.currentPlayerIndex];
    const playerStatuses = game.players.map((p, idx) => {
        const isCurrent = idx === game.currentPlayerIndex;
        return `${isCurrent ? '⚡' : '💤'} ${isCurrent ? `**[ ${p.username} ]**` : p.username}${isCurrent ? ` *(Phải đi: ${game.turnsLeft} lượt)*` : ''}\n└─ 🗂️ Bài ẩn: \`[ ${p.hand.length} lá ]\``;
    }).join('\n\n');

    const progressFill = Math.min(Math.round((game.deck.length / 25) * 10), 10);
    const progressBar = '🟩'.repeat(progressFill) + '⬜'.repeat(10 - progressFill);

    const embed = new EmbedBuilder()
        .setTitle('🔥 KÊNH ĐẤU MÈO NỔ - OPTIMIZED v2 🔥')
        .setDescription(`⚡ **LƯỢT HIỆN TẠI:** <@${activePlayer.id}>\n\n${playerStatuses}\n\n───\n📦 **Bộ bài bốc:** [${game.deck.length} lá]\n${progressBar}\n───\n📰 **Nhật ký:**\n> \`${game.actionLog}\``)
        .setColor('#d35400')
        .setFooter({ text: 'Hệ thống tự động cập nhật bài ẩn ở tin nhắn Ephemeral của bạn!' });

    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('btn_draw').setLabel('Rút Bài 🃏').setStyle(ButtonStyle.Danger))] };
}

function drawPrivateHand(userId) {
    const userObj = game.players.find(p => p.id === userId);
    if (!userObj) return { content: 'Bạn đã bị loại hoặc không ở trong trận.' };

    if (game.pendingFavor && game.pendingFavor.targetId === userId) {
        const favorMenu = new StringSelectMenuBuilder().setCustomId('menu_favor_give').setPlaceholder('Chọn 1 lá để cống nạp ngay...');
        userObj.hand.forEach((c, i) => favorMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel(c).setValue(`${i}`)));
        return { content: '🤝 **BẠN BỊ ĐÒI BÀI (FAVOR):** Chọn bài để giao nộp:', components: [new ActionRowBuilder().addComponents(favorMenu)], flags: MessageFlags.Ephemeral };
    }

    const embed = new EmbedBuilder()
        .setTitle('🔮 KHO BÀI ẨN CỦA BẠN')
        .setDescription(`🃏 **Bài của bạn:**\n${userObj.hand.map((c, i) => `${i+1}. ${c}`).join('\n')}`).setColor('#2c3e50');

    const selectMenu = new StringSelectMenuBuilder().setCustomId('menu_play_card').setPlaceholder('Chọn bài để đánh...');
    const counts = {};
    userObj.hand.forEach(c => { if(!c.includes('Defuse')) counts[c] = (counts[c] || 0) + 1; });

    let hasOptions = false;
    for (const [card, qty] of Object.entries(counts)) {
        hasOptions = true;
        selectMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`Đánh lẻ: ${card}`).setValue(`single_${card}`));
        if (qty >= 2) selectMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`🔥 ĐÔI (Cướp ẩn): ${card}`).setValue(`pair_${card}`));
        if (qty >= 3) selectMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`👑 BỘ BA (Đoán bài): ${card}`).setValue(`triple_${card}`));
    }
    if (!hasOptions) selectMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel('Không có bài khả dụng').setValue('none').setDisabled(true));

    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(selectMenu)], flags: MessageFlags.Ephemeral };
}

async function updateAllPlayerHands() {
    for (const p of game.players) {
        const cached = game.playerMessages[p.id];
        if (cached) await cached.editReply(drawPrivateHand(p.id)).catch(() => {});
    }
}

function moveToNextPlayer() {
    game.currentPlayerIndex = (game.currentPlayerIndex + 1) % game.players.length;
    game.turnsLeft = 1;
}

client.once('ready', () => console.log(`Bot Mèo Nổ Slash Command Đã Sẵn Sàng!`));

// LẮNG NGHE TƯƠNG TÁC (INTERACTION)
client.on('interactionCreate', async (interaction) => {
    if (game.isPlaying && interaction.user && !game.playerMessages[interaction.user.id]) {
        if (game.players.some(p => p.id === interaction.user.id)) game.playerMessages[interaction.user.id] = interaction;
    }

    const activePlayer = game.players[game.currentPlayerIndex];

    if (interaction.isChatInputCommand()) {
        const { commandName } = interaction;

        // LỆNH 1: /stop
        if (commandName === 'stop') {
            if (!game.isPlaying && !game.isRegistering) {
                return interaction.reply({ content: '❌ Hiện tại không có trận đấu nào đang diễn ra để dừng.', flags: MessageFlags.Ephemeral });
            }

            const isLobbyOwner = game.players[0] && interaction.user.id === game.players[0].id;
            const isAdmin = interaction.member.permissions.has('Administrator');

            if (!isLobbyOwner && !isAdmin) {
                return interaction.reply({ content: '❌ Bạn không có quyền dừng trận đấu này!', flags: MessageFlags.Ephemeral });
            }

            if (game.interval) clearInterval(game.interval);
            
            game.isRegistering = false; game.isPlaying = false; game.players = []; game.deck = [];
            game.currentPlayerIndex = 0; game.turnsLeft = 1; game.pendingFavor = null; game.playerMessages = {};
            game.actionLog = 'Trận đấu đã bị hủy bỏ!';

            return interaction.reply({ embeds: [new EmbedBuilder().setTitle('🛑 TRẬN ĐẤU BỊ HỦY').setDescription(`Người chơi <@${interaction.user.id}> đã chủ động hủy trận đấu. Hệ thống đã reset!`).setColor('#c0392b')] });
        }

        // LỆNH 2: /help
        if (commandName === 'help') {
            const helpEmbed = new EmbedBuilder()
                .setTitle('📖 CẨM NANG SINH TỒN MÈO NỔ')
                .setDescription('Trò chơi rút bom sinh tử. Mục tiêu là người cuối cùng còn sống sót!')
                .addFields(
                    { name: '💣 Exploding Kitten', value: 'Bốc trúng lá này? Bùm! Bạn bị loại ngay lập tức trừ khi có Defuse.' },
                    { name: '🟢 Defuse', value: 'Lá bài hộ mệnh, tự động gỡ bom và đưa bom trở lại xấp bài ngẫu nhiên.' },
                    { name: '⚔️ Attack / ⏭️ Skip', value: 'Attack: Kết thúc lượt bốc, dồn lượt phạt sang người sau. Skip: Bỏ qua 1 lượt bốc.' },
                    { name: '🔮 See the Future / 🔀 Shuffle', value: 'See the Future: Xem kín 3 lá đầu. Shuffle: Xáo trộn xấp bài bốc.' },
                    { name: '🤝 Favor', value: 'Ép một đối thủ tự chọn 1 lá để cống nạp cho bạn.' },
                    { name: '🐱 Combo Mèo Thường (Taco, Beard, Rainbow...)', value: '• Đôi cùng loại: Cướp ngẫu nhiên 1 lá bài ẩn.\n• Bộ ba cùng loại: Chọn mục tiêu và đoán tên bài, trúng thì lấy bài!' }
                ).setColor('#3498db');
            return interaction.reply({ embeds: [helpEmbed], flags: MessageFlags.Ephemeral });
        }

        // LỆNH 3: /rank
        if (commandName === 'rank') {
            const sorted = Object.entries(leaderboards).sort((a, b) => b[1] - a[1]).slice(0, 5);
            const rankList = sorted.length > 0 ? sorted.map((u, i) => `\`#${i+1}\` **${u[0]}** — **${u[1]}** trận thắng`).join('\n') : 'Hiện chưa có dữ liệu giải đấu nào!';
            return interaction.reply({ embeds: [new EmbedBuilder().setTitle('🏆 BẢNG XẾP HẠNG THÀNH TÍCH MÈO NỔ').setDescription(rankList).setColor('#9b59b6')] });
        }

        // LỆNH 4: /play
        if (commandName === 'play') {
            if (game.isPlaying || game.isRegistering) return interaction.reply({ content: '❌ Hệ thống đang bận vận hành phòng chơi khác.', flags: MessageFlags.Ephemeral });

            game.isRegistering = true;
            game.players = [{ id: interaction.user.id, username: interaction.user.username, hand: [] }];
            let timeLeft = 20;

            const buildLobbyEmbed = (s) => new EmbedBuilder()
                .setTitle('💣 PHÒNG CHỜ THI ĐẤU MÈO NỔ 💣')
                .setDescription(`Chủ phòng: **${game.players[0].username}**\n\n**Danh sách thành viên (${game.players.length}/5):**\n${game.players.map((p, i) => `\`${i+1}\` 🔹 ${p.username}`).join('\n')}\n\n⏱️ Tự động bắt đầu sau: **${s} giây**`).setColor('#f1c40f');

            const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('btn_join').setLabel('Sẵn Sàng Tham Gia 🎮').setStyle(ButtonStyle.Primary));
            await interaction.reply({ embeds: [buildLobbyEmbed(timeLeft)], components: [row] });

            game.interval = setInterval(async () => {
                timeLeft--;
                if (timeLeft > 0) {
                    await interaction.editReply({ embeds: [buildLobbyEmbed(timeLeft)] }).catch(() => {});
                } else {
                    clearInterval(game.interval);
                    game.isRegistering = false;
                    if (game.players.length >= 2) {
                        game.isPlaying = true; initGameDeck();
                        await interaction.editReply(drawBoard()).catch(() => {});
                        await interaction.followUp({ content: '🔔 **ĐANG KHỞI TẠO BÀN CHƠI...** Mọi người hãy bấm nút "Rút Bài" để kích hoạt kho bài ẩn riêng tư ngay phía dưới!' });
                    } else {
                        await interaction.editReply({ embeds: [new EmbedBuilder().setTitle('❌ HỦY PHÒNG').setDescription('Không đủ số lượng 2 người chơi để khai cuộc.').setColor('#7f8c8d')], components: [] }).catch(() => {});
                    }
                }
            }, 1000);
        }
    }

    // NÚT BẤM THAM GIA PHÒNG CHỜ
    if (interaction.isButton() && interaction.customId === 'btn_join' && game.isRegistering) {
        if (game.players.some(p => p.id === interaction.user.id)) return interaction.reply({ content: 'Bạn đã ở trong phòng chờ.', flags: MessageFlags.Ephemeral });
        if (game.players.length >= 5) return interaction.reply({ content: 'Phòng đã đầy (Tối đa 5 người).', flags: MessageFlags.Ephemeral });
        game.players.push({ id: interaction.user.id, username: interaction.user.username, hand: [] });
        return interaction.reply({ content: 'Đăng ký tham gia thành công!', flags: MessageFlags.Ephemeral });
    }

    if (!game.isPlaying) return;

    // DANH MỤC CHỌN ĐÁNH BÀI CỦA NGƯỜI CHƠI
    if (interaction.isStringSelectMenu() && interaction.customId === 'menu_play_card') {
        if (interaction.user.id !== activePlayer.id) return interaction.reply({ content: 'Chưa tới lượt đi hợp lệ của bạn!', flags: MessageFlags.Ephemeral });
        if (game.pendingFavor) return interaction.reply({ content: 'Hãy giải quyết xong thủ tục Favor trước.', flags: MessageFlags.Ephemeral });

        const [mode, cardName] = interaction.values[0].split('_');

        // GIAO DIỆN MỚI TỐI ƯU: Nếu dùng Đôi, Ba hoặc Favor -> Hiện menu chọn User trực quan thay vì gõ chữ
        if (mode === 'pair' || (mode === 'single' && cardName.includes('Favor')) || mode === 'triple') {
            const userSelect = new UserSelectMenuBuilder()
                .setCustomId(`select_target_${mode}_${cardName}`)
                .setPlaceholder('🎯 Chọn đối thủ bạn muốn nhắm vào...');

            return interaction.reply({ 
                content: `🔮 Bạn đang dùng **${cardName}**. Hãy chọn mục tiêu từ menu bên dưới:`, 
                components: [new ActionRowBuilder().addComponents(userSelect)], 
                flags: MessageFlags.Ephemeral 
            });
        }

        const idx = activePlayer.hand.indexOf(cardName);
        if (idx !== -1) activePlayer.hand.splice(idx, 1);

        if (cardName.includes('Skip')) {
            game.turnsLeft--; game.actionLog = `⏭️ ${activePlayer.username} đánh Skip bỏ lượt.`;
            if (game.turnsLeft <= 0) moveToNextPlayer();
        } else if (cardName.includes('Attack')) {
            game.actionLog = `⚔️ ${activePlayer.username} tung Attack dồn lượt phạt sang người sau!`;
            game.currentPlayerIndex = (game.currentPlayerIndex + 1) % game.players.length;
            game.turnsLeft = (game.turnsLeft > 1 ? game.turnsLeft - 1 : 0) + 2;
        } else if (cardName.includes('Shuffle')) {
            game.deck = game.deck.sort(() => Math.random() - 0.5);
            game.actionLog = `🔀 ${activePlayer.username} xáo bộ bài bốc.`;
        } else if (cardName.includes('See the Future')) {
            const topThree = game.deck.slice(-3).reverse();
            game.actionLog = `🔮 ${activePlayer.username} dùng See the Future nhìn trước tương lai.`;
            await interaction.reply({ content: `🔮 **3 lá bài ẩn đầu xập:**\n${topThree.map((c, i) => `\`Top ${i + 1}\` 🔸 ${c}`).join('\n')}`, flags: MessageFlags.Ephemeral });
            
            const allMsgs = await interaction.channel.messages.fetch({ limit: 10 });
            const boardMsg = allMsgs.find(m => m.embeds.length > 0 && m.embeds[0].title.includes('KÊNH ĐẤU MÈO NỔ'));
            if (boardMsg) await boardMsg.edit(drawBoard());
            await updateAllPlayerHands();
            return;
        } else {
            game.actionLog = `🐱 ${activePlayer.username} đánh lẻ ${cardName} (vô hiệu lực).`;
        }

        await interaction.reply({ content: 'Đã đánh bài!', flags: MessageFlags.Ephemeral });
        const allMsgs = await interaction.channel.messages.fetch({ limit: 10 });
        const boardMsg = allMsgs.find(m => m.embeds.length > 0 && m.embeds[0].title.includes('KÊNH ĐẤU MÈO NỔ'));
        if (boardMsg) await boardMsg.edit(drawBoard());
        await updateAllPlayerHands();
    }

    // LẮNG NGHE SỰ KIỆN CHỌN NGƯỜI CHƠI TỪ MENU (THAY THẾ MODAL GÕ CHỮ CŨ)
    if (interaction.isUserSelectMenu() && interaction.customId.startsWith('select_target_')) {
        if (interaction.user.id !== activePlayer.id) return interaction.reply({ content: 'Không phải lượt của bạn!', flags: MessageFlags.Ephemeral });

        const parts = interaction.customId.split('_');
        const mode = parts[2]; const cardName = parts[3];
        const targetId = interaction.values[0];
        const targetUser = game.players.find(p => p.id === targetId);

        if (!targetUser) return interaction.reply({ content: '❌ Người này không ở trong phòng game!', flags: MessageFlags.Ephemeral });
        if (targetUser.id === activePlayer.id) return interaction.reply({ content: '❌ Bạn không thể tự chọn chính mình!', flags: MessageFlags.Ephemeral });
        if (targetUser.hand.length === 0) return interaction.reply({ content: `❌ ${targetUser.username} đã hết bài!`, flags: MessageFlags.Ephemeral });

        // Xử lý Cặp Đôi (Pair)
        if (mode === 'pair') {
            activePlayer.hand.splice(activePlayer.hand.indexOf(cardName), 1);
            activePlayer.hand.splice(activePlayer.hand.indexOf(cardName), 1);
            
            const stolen = targetUser.hand.splice(Math.floor(Math.random() * targetUser.hand.length), 1)[0];
            activePlayer.hand.push(stolen);
            game.actionLog = `🔥 ${activePlayer.username} đánh cặp ${cardName}, cướp ngẫu nhiên 1 lá của ${targetUser.username}!`;
            await interaction.reply({ content: `✅ Bạn đã cướp thành công 1 lá bài từ ${targetUser.username}!`, flags: MessageFlags.Ephemeral });
        } 
        // Xử lý bài đòi quà (Favor)
        else if (cardName.includes('Favor')) {
            activePlayer.hand.splice(activePlayer.hand.indexOf(cardName), 1);
            game.pendingFavor = { attackerId: activePlayer.id, targetId: targetUser.id };
            game.actionLog = `🤝 ${activePlayer.username} đánh Favor! Yêu cầu ${targetUser.username} nộp bài ẩn.`;
            await interaction.reply({ content: `🤝 Đã gửi yêu cầu đòi bài đến ${targetUser.username}.`, flags: MessageFlags.Ephemeral });
        }
        // Xử lý bộ ba (Triple) -> Chỉ hiện modal nhập TÊN BÀI để đoán
        else if (mode === 'triple') {
            const modal = new ModalBuilder().setCustomId(`modal_tripleguess_${targetUser.id}_${cardName}`).setTitle('👑 ĐOÁN TÊN LÁ BÀI');
            const cardInput = new TextInputBuilder().setCustomId('card_guess').setLabel(`Bạn đoán ${targetUser.username} có lá gì?`).setPlaceholder('Ví dụ: Defuse, Skip, Attack...').setStyle(TextInputStyle.Short).setRequired(true);
            modal.addComponents(new ActionRowBuilder().addComponents(cardInput));
            return interaction.showModal(modal);
        }

        const allMsgs = await interaction.channel.messages.fetch({ limit: 10 });
        const boardMsg = allMsgs.find(m => m.embeds.length > 0 && m.embeds[0].title.includes('KÊNH ĐẤU MÈO NỔ'));
        if (boardMsg) await boardMsg.edit(drawBoard());
        await updateAllPlayerHands();
    }

    // XỬ LÝ MODAL ĐOÁN BÀI (DÀNH RIÊNG CHO COMBO 3 LÁ)
    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_tripleguess_')) {
        const parts = interaction.customId.split('_');
        const targetId = parts[2]; const cardName = parts[3];
        const cardGuessInput = interaction.fields.getTextInputValue('card_guess').trim().toLowerCase();
        
        const targetUser = game.players.find(p => p.id === targetId);
        for (let i = 0; i < 3; i++) activePlayer.hand.splice(activePlayer.hand.indexOf(cardName), 1);

        const foundIdx = targetUser.hand.findIndex(c => c.toLowerCase().includes(cardGuessInput));

        if (foundIdx !== -1) {
            const stolen = targetUser.hand.splice(foundIdx, 1)[0];
            activePlayer.hand.push(stolen);
            game.actionLog = `👑 ĐOÁN ĐÚNG! ${activePlayer.username} tước thành công lá "${stolen}" từ tay ${targetUser.username}!`;
            await interaction.reply({ content: `🎉 Chuẩn xác! Bạn đã cướp lá bài đó.`, flags: MessageFlags.Ephemeral });
        } else {
            game.actionLog = `💸 ĐOÁN SAI! Combo 3 lá của ${activePlayer.username} đã bị lãng phí vô ích.`;
            await interaction.reply({ content: `❌ Đoán sai rồi! Đối thủ không có lá đó.`, flags: MessageFlags.Ephemeral });
        }

        const allMsgs = await interaction.channel.messages.fetch({ limit: 10 });
        const boardMsg = allMsgs.find(m => m.embeds.length > 0 && m.embeds[0].title.includes('KÊNH ĐẤU MÈO NỔ'));
        if (boardMsg) await boardMsg.edit(drawBoard());
        await updateAllPlayerHands();
    }

    // MENU ĐỂ NẠP BÀI KHI BỊ TRÚNG FAVOR
    if (interaction.isStringSelectMenu() && interaction.customId === 'menu_favor_give') {
        if (!game.pendingFavor || game.pendingFavor.targetId !== interaction.user.id) return interaction.reply({ content: 'Không hợp lệ.', flags: MessageFlags.Ephemeral });
        const cardIdx = parseInt(interaction.values[0]);
        const attackerUser = game.players.find(p => p.id === game.pendingFavor.attackerId);
        const targetUser = game.players.find(p => p.id === game.pendingFavor.targetId);

        if (targetUser && attackerUser) {
            const givenCard = targetUser.hand.splice(cardIdx, 1)[0];
            attackerUser.hand.push(givenCard);
            game.actionLog = `✅ ${targetUser.username} cống nạp thành công 1 lá bài cho ${attackerUser.username} qua lá Favor.`;
        }
        game.pendingFavor = null;
        await interaction.reply({ content: 'Đã nộp bài ẩn!', flags: MessageFlags.Ephemeral });
        const allMsgs = await interaction.channel.messages.fetch({ limit: 10 });
        const boardMsg = allMsgs.find(m => m.embeds.length > 0 && m.embeds[0].title.includes('KÊNH ĐẤU MÈO NỔ'));
        if (boardMsg) await boardMsg.edit(drawBoard());
        await updateAllPlayerHands();
    }

    // NÚT BẤM RÚT BÀI 🃏
    if (interaction.isButton() && interaction.customId === 'btn_draw') {
        if (interaction.user.id !== activePlayer.id) {
            await interaction.reply(drawPrivateHand(interaction.user.id));
            return;
        }
        if (game.pendingFavor) return interaction.reply({ content: 'Vui lòng giải quyết xong lá bài Favor!', flags: MessageFlags.Ephemeral });

        const drawnCard = game.deck.pop();

        if (drawnCard.includes('EXPLODING KITTEN')) {
            const defuseIdx = activePlayer.hand.indexOf('Defuse 🟢');
            if (defuseIdx !== -1) {
                activePlayer.hand.splice(defuseIdx, 1);
                game.deck.push('EXPLODING KITTEN 💣');
                game.deck = game.deck.sort(() => Math.random() - 0.5);
                game.actionLog = `💥 HÚ VÍA! ${activePlayer.username} bốc trúng Mèo Nổ nhưng kịp kích hoạt Defuse 🟢 để gài lại bom ẩn!`;
                game.turnsLeft--; if (game.turnsLeft <= 0) moveToNextPlayer();
            } else {
                game.players.splice(game.currentPlayerIndex, 1);
                game.actionLog = `💀 NỔ TUNG XÁC! ${activePlayer.username} bốc trúng Mèo Nổ và bị LOẠI!`;

                if (game.players.length === 1) {
                    game.isPlaying = false;
                    const winnerName = game.players[0].username;
                    leaderboards[winnerName] = (leaderboards[winnerName] || 0) + 1; 

                    return await interaction.update({ embeds: [new EmbedBuilder().setTitle('🏆 CUỘC ĐẤU KẾT THÚC').setDescription(`🎉 Nhà vô địch sống sót cuối cùng: **${winnerName}**!\n\n*(Điểm thắng đã được cộng vào bảng xếp hạng \`/rank\`)*`).setColor('#2ecc71')], components: [] });
                }
                if (game.currentPlayerIndex >= game.players.length) game.currentPlayerIndex = 0;
                game.turnsLeft = 1;
            }
        } else {
            activePlayer.hand.push(drawnCard);
            game.actionLog = `🃏 ${activePlayer.username} bốc thêm 1 lá bài an toàn.`;
            game.turnsLeft--; if (game.turnsLeft <= 0) moveToNextPlayer();
        }

        await interaction.update(drawBoard());
        await updateAllPlayerHands();
    }
});


client.login(process.env.DISCORD_TOKEN);