import html from "./master.html?raw"
import { getCampanhasByMaster, getPlayersByCampanha, removePlayerFromCampanha, getFichasByCampanha, deleteCampanha } from "../../useApi/index.js"
import { adicionarEmojiRaca } from "../../data/racas.js"
import { limparEmojiClasse } from "../../data/classes.js"
import socket from "../../lib/socket.js"

export default {
  html,
  data() {
    return {
      myCampaigns: [],
      selectedCampaignId: "",
      campaignPlayers: [],
      campaignFichas: [],
      campaignRolls: [],
      rollsModalOpen: false,
      initiativeModalOpen: false,
      playersExpanded: false,
      fichasExpanded: false,
      viewChar: null,
      initiativeOrder: [],
      currentTurn: 0,
      draggingInitiativeIndex: null,
      autoSeedInitiative: true,
      initName: "",
      initValue: "",
      showCampaignCharacterPicker: false,
      deletingCampaign: false,
      bookOpen: false,
      masterTab: "campaigns",

      init() {
        this.loadCampaigns()
        socket.on("grimorio", (payload) => {
          if (!this.selectedCampaignId) return
          const roll = payload && typeof payload === "object" ? payload : { msg: payload }
          const activeRoom = this.selectedCampaign?.chaveLink
          if (roll.salaId && activeRoom && roll.salaId !== activeRoom) return
          this.campaignRolls.unshift({
            id: `${Date.now()}-${Math.random()}`,
            playerName: roll.playerName || "Jogador",
            msg: String(roll.msg ?? ""),
            time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          })
          this.campaignRolls = this.campaignRolls.slice(0, 50)
        })
        this.$watch("$store.auth.user", () => {
          this.loadCampaigns()
          this.loadPlayers()
        })
      },

      async loadCampaigns() {
        const user = this.$store.auth.user
        if (!user?.id) return
        try {
          const { data } = await getCampanhasByMaster(user.id)
          this.myCampaigns = data?.campanhas || []
        } catch (err) {
          const msg = err?.response?.data?.ErroMessage || "Erro ao listar campanhas."
          this.$store.toasts.push(msg, "error")
        }
      },

      get selectedCampaign() {
        return this.myCampaigns.find(c => c.id === this.selectedCampaignId) || null
      },

      racaEmoji(nome) {
        return adicionarEmojiRaca(nome)
      },

      nomeClasse(nome) {
        return limparEmojiClasse(nome)
      },

      openBook() {
        this.bookOpen = true
      },

      closeBook() {
        this.bookOpen = false
      },

      initiativeSeedStorageKey() {
        return `grimorio_initiative_seeded_${this.$store.auth.user?.id || "guest"}`
      },

      isInitiativeSeeded(campaignId) {
        try {
          const seeded = JSON.parse(localStorage.getItem(this.initiativeSeedStorageKey()) || "[]")
          return Array.isArray(seeded) && seeded.includes(campaignId)
        } catch {
          return false
        }
      },

      markInitiativeSeeded(campaignId) {
        if (!campaignId) return
        try {
          const key = this.initiativeSeedStorageKey()
          const seeded = JSON.parse(localStorage.getItem(key) || "[]")
          const ids = Array.isArray(seeded) ? seeded : []
          if (!ids.includes(campaignId)) localStorage.setItem(key, JSON.stringify([...ids, campaignId]))
        } catch {}
      },

      selectCampaign(campaign) {
        this.selectedCampaignId = campaign.id
        this.autoSeedInitiative = !this.isInitiativeSeeded(campaign.id)
        this.markInitiativeSeeded(campaign.id)
        this.rollsModalOpen = false
        this.initiativeModalOpen = false
        this.showCampaignCharacterPicker = false
        this.campaignRolls = []
        this.campaignPlayers = []
        this.campaignFichas = []
        this.initiativeOrder = []
        this.currentTurn = 0
        if (campaign.chaveLink) {
          localStorage.setItem("sala-chave", campaign.chaveLink)
          socket.emit("entrarSala", { salaId: campaign.chaveLink })
        }
        this.loadPlayers()
        this.loadFichas()
      },

      backToCampaigns() {
        this.markInitiativeSeeded(this.selectedCampaignId)
        this.autoSeedInitiative = false
        this.selectedCampaignId = ""
        this.campaignPlayers = []
        this.campaignFichas = []
        this.campaignRolls = []
        this.initiativeOrder = []
        this.currentTurn = 0
        this.initName = ""
        this.initValue = ""
        this.rollsModalOpen = false
        this.initiativeModalOpen = false
        this.showCampaignCharacterPicker = false
      },

      closeRollsModal() {
        this.rollsModalOpen = false
      },

      openRollsModal() {
        if (window.matchMedia("(max-width: 900px)").matches) this.initiativeModalOpen = false
        this.rollsModalOpen = true
      },

      openInitiativeModal() {
        if (window.matchMedia("(max-width: 900px)").matches) this.rollsModalOpen = false
        this.initiativeModalOpen = true
      },

      closeInitiativeModal() {
        this.initiativeModalOpen = false
        this.showCampaignCharacterPicker = false
      },

      selectInitiativeCharacter(character) {
        const characterId = `ficha-${character.id ?? character.nomePersonagem}`
        const characterIndex = this.initiativeOrder.findIndex((entry) => entry.id === characterId)
        if (characterIndex >= 0) {
          this.currentTurn = characterIndex
        } else {
          this.initName = character.nomePersonagem || ""
        }
        this.showCampaignCharacterPicker = false
      },

      syncInitiativeParticipants() {
        const participants = [
          ...this.campaignPlayers.map((player) => ({
            id: `player-${player.id ?? player.name}`,
            nome: player.name,
            tipo: "Player",
          })),
          ...this.campaignFichas.map((character) => ({
            id: `ficha-${character.id ?? character.nomePersonagem}`,
            nome: character.nomePersonagem,
            tipo: "Personagem",
          })),
        ].filter((participant) => participant.nome)
        const participantIds = new Set(participants.map((participant) => participant.id))
        const activeEntry = this.initiativeOrder[this.currentTurn]
        this.initiativeOrder = this.initiativeOrder.filter((entry) => !entry.automatico || participantIds.has(entry.id))
        if (!this.autoSeedInitiative) {
          this.currentTurn = this.initiativeOrder.length ? Math.max(0, this.initiativeOrder.indexOf(activeEntry)) : 0
          return
        }
        const existingIds = new Set(this.initiativeOrder.map((entry) => entry.id))
        participants.forEach((participant) => {
          if (!existingIds.has(participant.id)) {
            this.initiativeOrder.push({ ...participant, valor: 0, automatico: true })
          }
        })
        this.currentTurn = this.initiativeOrder.length ? Math.max(0, this.initiativeOrder.indexOf(activeEntry)) : 0
      },

      async copyCode() {
        const code = this.selectedCampaign?.chaveLink || ""
        try {
          await navigator.clipboard.writeText(code)
          this.$store.toasts.push("Código copiado!", "success")
        } catch {
          this.$store.toasts.push("Não foi possível copiar o código.", "error")
        }
      },

      async removeCampaign() {
        const campanha = this.selectedCampaign
        if (!campanha || this.deletingCampaign) return
        const userId = this.$store.auth.user?.id
        if (!await this.$store.confirmation.request({
          title: "Excluir campanha?",
          message: `A campanha “${campanha.nomeCampanha}” será excluída permanentemente e deixará de aparecer para seus participantes. Esta ação não pode ser desfeita.`,
          confirmLabel: "Excluir campanha",
        })) return
        if (this.$store.auth.user?.id !== userId || this.deletingCampaign) return
        this.deletingCampaign = true
        try {
          await deleteCampanha(campanha.id)
          this.$store.toasts.push(`Campanha "${campanha.nomeCampanha}" deletada.`, "success")
          this.selectedCampaignId = ""
          this.campaignPlayers = []
          this.campaignFichas = []
          this.initiativeOrder = []
          this.currentTurn = 0
        this.initName = ""
        this.initValue = ""
          this.campaignRolls = []
          this.initiativeModalOpen = false
          this.rollsModalOpen = false
          await this.loadCampaigns()
        } catch (err) {
          const msg = err?.response?.data?.ErroMessage || "Erro ao deletar campanha."
          this.$store.toasts.push(msg, "error")
        } finally {
          this.deletingCampaign = false
        }
      },

      async loadPlayers() {
        const user = this.$store.auth.user
        if (!user?.id || !this.selectedCampaignId) return
        const campaignId = this.selectedCampaignId
        try {
          const { data } = await getPlayersByCampanha(campaignId)
          if (this.selectedCampaignId !== campaignId) return
          const campanhas = data?.players || []
          this.campaignPlayers = campanhas[0]?.players || []
          this.syncInitiativeParticipants()
        } catch (err) {
          if (this.selectedCampaignId !== campaignId) return
          const msg = err?.response?.data?.ErroMessage || "Erro ao listar players."
          this.$store.toasts.push(msg, "error")
          this.campaignPlayers = []
          this.syncInitiativeParticipants()
        }
      },

      async removePlayer(p) {
        if (!this.selectedCampaignId) return
        try {
          await removePlayerFromCampanha(p.id, this.selectedCampaignId)
          this.$store.toasts.push(`${p.name} removido da campanha.`, "success")
          await this.loadPlayers()
        } catch (err) {
          const msg = err?.response?.data?.ErroMessage || "Erro ao remover player."
          this.$store.toasts.push(msg, "error")
        }
      },

      async loadFichas() {
        if (!this.selectedCampaignId) {
          this.campaignFichas = []
          return
        }
        const campaignId = this.selectedCampaignId
        try {
          const { data } = await getFichasByCampanha(campaignId)
          if (this.selectedCampaignId !== campaignId) return
          this.campaignFichas = data?.fichas?.fichasTormenta || []
          this.syncInitiativeParticipants()
        } catch (err) {
          if (this.selectedCampaignId !== campaignId) return
          const msg = err?.response?.data?.ErroMessage || "Erro ao listar fichas da campanha."
          this.$store.toasts.push(msg, "error")
          this.campaignFichas = []
          this.syncInitiativeParticipants()
        }
      },

      editFicha(f) {
        this.$store.masterView.ficha = { ...f, campanhaId: this.selectedCampaignId || f.campanhaId || null }
        this.$store.toasts.push(`Editando ficha "${f.nomePersonagem}".`, "info")
      },

      addInitiative() {
        if (!this.initName.trim()) return
        this.initiativeOrder.push({
          id: `manual-${Date.now()}-${Math.random()}`,
          nome: this.initName.trim(),
          tipo: "Manual",
          valor: Number(this.initValue) || 0,
        })
        this.initName = ""
        this.initValue = ""
      },

      startInitiativeDrag(index, event) {
        this.draggingInitiativeIndex = index
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move"
          event.dataTransfer.setData("text/plain", String(index))
        }
      },

      dropInitiative(targetIndex) {
        const sourceIndex = this.draggingInitiativeIndex
        this.draggingInitiativeIndex = null
        if (sourceIndex === null) return
        const fromIndex = Number(sourceIndex)
        if (targetIndex < 0 || targetIndex >= this.initiativeOrder.length) return
        const activeEntry = this.initiativeOrder[this.currentTurn]
        const [entry] = this.initiativeOrder.splice(fromIndex, 1)
        this.initiativeOrder.splice(targetIndex, 0, entry)
        this.currentTurn = Math.max(0, this.initiativeOrder.indexOf(activeEntry))
      },

      removeInitiative(index) {
        const activeEntry = this.initiativeOrder[this.currentTurn]
        this.initiativeOrder.splice(index, 1)
        this.currentTurn = this.initiativeOrder.length ? Math.max(0, this.initiativeOrder.indexOf(activeEntry)) : 0
      },

      previousTurn() {
        if (this.initiativeOrder.length) {
          this.currentTurn = (this.currentTurn - 1 + this.initiativeOrder.length) % this.initiativeOrder.length
        }
      },

      nextTurn() {
        if (this.initiativeOrder.length) {
          this.currentTurn = (this.currentTurn + 1) % this.initiativeOrder.length
        }
      },

      clearInitiative() {
        this.markInitiativeSeeded(this.selectedCampaignId)
        this.autoSeedInitiative = false
        this.initiativeOrder = []
        this.currentTurn = 0
      },
    }
  },
}
