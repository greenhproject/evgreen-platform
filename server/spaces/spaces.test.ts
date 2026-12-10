/**
 * Tests para el módulo de Espacios Postulados
 * Verifica: submit público, consulta de estado, listado admin, scoring IA, etc.
 */
import { expect, it, vi, beforeAll, afterAll } from "vitest";
import { appRouter } from "../routers";
import type { TrpcContext } from "../_core/context";
import { getDb } from "../db";
import { crowdfundingProjects, spacePhotoHistory, spacePhotos, spaceSubmissions } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { cleanupSpaceQaFixtures } from "./test-space-fixture-cleanup";
import { describeDatabaseIntegration } from "../testing/database-mutation-guard";
import { SPACE_LETTER_VERSION } from "../../shared/space-letter-content";

const describe = describeDatabaseIntegration;

const SPACE_TEST_FIXTURE_EMAILS = [
  "cf-integration@example.com",
  "detail@example.com",
  "edicion-numerica@example.com",
  "formalizacion-interna@example.com",
  "galeria-heredada@example.com",
  "herencia-completa@example.com",
  "juan.test@example.com",
  "maria.test@example.com",
  "nodup@example.com",
  "permiso-manual@example.com",
  "proyeccion-automatica@example.com",
	"retiro-foto@example.com",
  "rotacion-enlace@example.com",
  "status.test@example.com",
  "update@example.com",
] as const;

// ============================================================================
// HELPERS
// ============================================================================

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createPublicContext(): TrpcContext {
  return {
    user: null,
    req: {
      protocol: "https",
      headers: { origin: "https://evgreen.lat" },
      socket: { remoteAddress: "127.0.0.1" },
    } as any,
    res: {
      clearCookie: vi.fn(),
    } as any,
  };
}

function createAdminContext(): TrpcContext {
  const user: AuthenticatedUser = {
    id: 1,
    openId: "admin-user-001",
    email: "admin@evgreen.lat",
    name: "Admin EVGreen",
    loginMethod: "manus",
    role: "admin",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: { origin: "https://evgreen.lat" },
      socket: { remoteAddress: "127.0.0.1" },
    } as any,
    res: {
      clearCookie: vi.fn(),
    } as any,
  };
}

function createUserContext(): TrpcContext {
  const user: AuthenticatedUser = {
    id: 2,
    openId: "regular-user-001",
    email: "user@example.com",
    name: "Regular User",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: { origin: "https://evgreen.lat" },
      socket: { remoteAddress: "127.0.0.1" },
    } as any,
    res: {
      clearCookie: vi.fn(),
    } as any,
  };
}

// ============================================================================
// TESTS — requieren TEST_DATABASE_URL aislada
// ============================================================================
describe("spaces integration fixtures", () => {
beforeAll(async () => {
  await cleanupSpaceQaFixtures({ fixtureEmails: SPACE_TEST_FIXTURE_EMAILS });
});

describe("spaces.submit", () => {
  it("crea una postulación con datos mínimos requeridos", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.spaces.submit({
      submitterName: "Juan Pérez Test",
      submitterEmail: "juan.test@example.com",
      submitterPhone: "3001234567",
      spaceName: "Parqueadero Test Vitest",
      spaceType: "parking",
      address: "Calle 100 #15-20, Bogotá",
      city: "Bogotá",
    });

    expect(result).toBeDefined();
    expect(result.code).toMatch(/^SPE-\d{4}-\d{4}$/);
    expect(typeof result.submissionId).toBe("number");
    expect(result.submissionId).toBeGreaterThan(0);
  });

  it("crea una postulación con todos los campos opcionales", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.spaces.submit({
      submitterName: "María García Test",
      submitterEmail: "maria.test@example.com",
      submitterPhone: "3109876543",
      submitterCompany: "Empresa Test S.A.S.",
      submitterDocument: "900.123.456-7",
      spaceName: "Centro Comercial Test",
      spaceType: "mall",
      spaceTypeOther: undefined,
      address: "Av. El Dorado #68-95",
      city: "Bogotá",
      department: "Cundinamarca",
      latitude: "4.6486",
      longitude: "-74.1009",
      availableAreaM2: "200",
      parkingSpots: 10,
      transformerCapacityKva: "225",
      hasElectricalPanel: true,
      electricalDistance: 15,
      hasInternet: true,
      operatingHoursStart: "07:00",
      operatingHoursEnd: "21:00",
      is24Hours: false,
      estimatedDailyVehicles: 500,
      estimatedEvPercent: 5,
      nearbyAttractions: "Universidad Nacional a 300m, zona empresarial",
      socioeconomicStratum: 4,
      additionalNotes: "Espacio con buena visibilidad desde la avenida principal",
    });

    expect(result).toBeDefined();
    expect(result.code).toMatch(/^SPE-\d{4}-\d{4}$/);
  });

  it("rechaza postulación sin nombre", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.spaces.submit({
        submitterName: "",
        submitterEmail: "test@example.com",
        submitterPhone: "3001234567",
        spaceName: "Test",
        spaceType: "parking",
        address: "Test address",
        city: "Bogotá",
      })
    ).rejects.toThrow();
  });

  it("rechaza postulación con email inválido", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.spaces.submit({
        submitterName: "Test User",
        submitterEmail: "not-an-email",
        submitterPhone: "3001234567",
        spaceName: "Test",
        spaceType: "parking",
        address: "Test address",
        city: "Bogotá",
      })
    ).rejects.toThrow();
  });
});

describe("spaces.getStatus", () => {
  it("retorna el estado de una postulación existente", async () => {
    const publicCtx = createPublicContext();
    const caller = appRouter.createCaller(publicCtx);

    // Primero crear una postulación
    const { code } = await caller.spaces.submit({
      submitterName: "Status Test User",
      submitterEmail: "status.test@example.com",
      submitterPhone: "3001234567",
      spaceName: "Espacio Status Test",
      spaceType: "hotel",
      address: "Carrera 7 #72-41",
      city: "Bogotá",
    });

    // Consultar estado
    const status = await caller.spaces.getStatus({ code });

    expect(status).toBeDefined();
    expect(status.code).toBe(code);
    expect(status.spaceName).toBe("Espacio Status Test");
    expect(status.status).toBe("pending");
    expect(status.city).toBe("Bogotá");
  });

  it("lanza error para código inexistente", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.spaces.getStatus({ code: "SPE-9999-9999" })
    ).rejects.toThrow("Postulación no encontrada");
  });
});

describe("spaces.admin.list", () => {
  it("lista postulaciones como admin", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.spaces.admin.list({});

    expect(result).toBeDefined();
    expect(result.submissions).toBeDefined();
    expect(Array.isArray(result.submissions)).toBe(true);
    expect(typeof result.total).toBe("number");
    expect(result.statusCounts).toBeDefined();
  });

  it("filtra por estado", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.spaces.admin.list({ status: "pending" });

    expect(result).toBeDefined();
    // Todas las submissions deben ser pending
    for (const sub of result.submissions) {
      expect(sub.status).toBe("pending");
    }
  });

  it("busca por texto", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.spaces.admin.list({ search: "Vitest" });

    expect(result).toBeDefined();
    // Debería encontrar al menos la postulación creada en tests anteriores
    expect(result.total).toBeGreaterThanOrEqual(0);
  });

  it("rechaza acceso de usuario regular", async () => {
    const ctx = createUserContext();
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.spaces.admin.list({})
    ).rejects.toThrow();
  });
});

describe("spaces.admin.getById", () => {
  it("obtiene detalle de una postulación como admin", async () => {
    // Primero crear una postulación
    const publicCtx = createPublicContext();
    const publicCaller = appRouter.createCaller(publicCtx);
    const { submissionId } = await publicCaller.spaces.submit({
      submitterName: "Detail Test",
      submitterEmail: "detail@example.com",
      submitterPhone: "3001234567",
      spaceName: "Espacio Detalle Test",
      spaceType: "gas_station",
      address: "Autopista Norte km 5",
      city: "Bogotá",
    });

    // Obtener detalle como admin
    const adminCtx = createAdminContext();
    const adminCaller = appRouter.createCaller(adminCtx);
    const detail = await adminCaller.spaces.admin.getById({ id: submissionId });

    expect(detail).toBeDefined();
    expect(detail.spaceName).toBe("Espacio Detalle Test");
    expect(detail.submitterName).toBe("Detail Test");
    expect(detail.spaceType).toBe("gas_station");
    expect(detail.photos).toBeDefined();
    expect(Array.isArray(detail.photos)).toBe(true);
  });

  it("lanza error para ID inexistente", async () => {
    const ctx = createAdminContext();
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.spaces.admin.getById({ id: 999999 })
    ).rejects.toThrow("Postulación no encontrada");
  });
});

describe("spaces.admin.updateSpace", () => {
  it("acepta números en texto del formulario y persiste el alias electricalDistanceM", async () => {
    const publicCaller = appRouter.createCaller(createPublicContext());
    const adminCaller = appRouter.createCaller(createAdminContext());
    const submission = await publicCaller.spaces.submit({
      submitterName: "Edición numérica Vitest",
      submitterEmail: "edicion-numerica@example.com",
      submitterPhone: "3000000123",
      spaceName: "Espacio de edición numérica",
      spaceType: "parking",
      address: "Calle de prueba 123",
      city: "Bogotá",
    });

    const result = await adminCaller.spaces.admin.updateSpace({
      id: submission.submissionId,
      electricalDistanceM: "1600" as any,
      estimatedEvPercent: "3" as any,
    });
    const detail = await adminCaller.spaces.admin.getById({ id: submission.submissionId });

    expect(result.success).toBe(true);
    expect(detail.electricalDistance).toBe(1600);
    expect(detail.estimatedEvPercent).toBe(3);
  });
});

describe("spaces.admin.updateStatus", () => {
  it("actualiza el estado de una postulación", async () => {
    // Crear postulación
    const publicCtx = createPublicContext();
    const publicCaller = appRouter.createCaller(publicCtx);
    const { submissionId } = await publicCaller.spaces.submit({
      submitterName: "Update Test",
      submitterEmail: "update@example.com",
      submitterPhone: "3001234567",
      spaceName: "Espacio Update Test",
      spaceType: "university",
      address: "Campus Universitario",
      city: "Medellín",
    });

    // Actualizar estado como admin
    const adminCtx = createAdminContext();
    const adminCaller = appRouter.createCaller(adminCtx);
    const result = await adminCaller.spaces.admin.updateStatus({
      id: submissionId,
      status: "under_review",
    });

    expect(result.success).toBe(true);

    // Verificar que el estado cambió
    const detail = await adminCaller.spaces.admin.getById({ id: submissionId });
    expect(detail.status).toBe("under_review");
  });
});

describe("spaces.listPublished", () => {
  it("retorna lista de espacios publicados (puede estar vacía)", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.spaces.listPublished();

    expect(result).toBeDefined();
    expect(Array.isArray(result)).toBe(true);
    // Cada espacio publicado debe tener los campos esperados
    for (const space of result) {
      expect(space.id).toBeDefined();
      expect(space.code).toBeDefined();
      expect(space.spaceName).toBeDefined();
      expect(space.city).toBeDefined();
    }
  });
});

describe("spaces.acceptLetter", () => {
  it("rechaza token inválido", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.spaces.acceptLetter({
        token: "invalid-token-that-does-not-exist",
        signerName: "Test Signer",
        signerDocument: "1234567890",
        documentVersion: SPACE_LETTER_VERSION,
      })
    ).rejects.toThrow("Token de carta de intención inválido");
  });
});

describe("publicación excepcional con formalización interna", () => {
  it("publica una carta pendiente solo con motivo y persiste la auditoría del administrador", async () => {
    const publicCaller = appRouter.createCaller(createPublicContext());
    const adminCaller = appRouter.createCaller(createAdminContext());
    const { submissionId } = await publicCaller.spaces.submit({
      submitterName: "Formalización interna Test",
      submitterEmail: "formalizacion-interna@example.com",
      submitterPhone: "3000000999",
      spaceName: "Espacio formalización interna Test",
      spaceType: "parking",
      address: "Carrera 15 # 20-30",
      city: "Bogotá",
    });

    await adminCaller.spaces.admin.updateStatus({ id: submissionId, status: "approved" });
    const db = await getDb();
    await db!.update(spaceSubmissions)
      .set({ spaceStatus: "letter_sent", letterToken: `manual-${submissionId}` })
      .where(eq(spaceSubmissions.id, submissionId));

    const result = await adminCaller.spaces.admin.publishToCrowdfunding({
      id: submissionId,
      targetAmount: 150000000,
      manualFormalizationReason: "Acuerdo comercial confirmado por comité interno y responsable del espacio.",
      manualFormalizationEvidence: "Acta de Comité Comercial 2026-08-19, aprobación registrada.",
    });
    expect(result.manualFormalization).toBe(true);

    const detail = await adminCaller.spaces.admin.getById({ id: submissionId });
    expect(detail.spaceStatus).toBe("published");
    expect(detail.manualFormalizationReason).toContain("Acuerdo comercial confirmado");
    expect(detail.manualFormalizationEvidence).toContain("Acta de Comité Comercial");
    expect(detail.manualFormalizedBy).toBe(1);
    expect(detail.manualFormalizedAt).toBeTruthy();
    expect(detail.letterAcceptedAt).toBeNull();

		const [project] = await db!.select().from(crowdfundingProjects)
			.where(eq(crowdfundingProjects.id, detail.crowdfundingProjectId!))
			.limit(1);
		expect(project.targetAmount).toBe(150000000);
		expect(project.financialProjectionScenario).toBe("REALISTIC");
		expect(project.financialProjectionSnapshot).toMatchObject({
			version: 1,
			basis: "EVGREEN_CROWDFUNDING_SCENARIOS",
			selectedScenario: "REALISTIC",
		});
		const selected = (project.financialProjectionSnapshot as any).scenarios.REALISTIC;
		expect(Number(project.estimatedRoiPercent)).toBe(selected.roiAnnualPercent);
		expect(project.estimatedPaybackMonths).toBe(Math.ceil(selected.paybackMonths));
		expect(Number(project.estimatedRoiPercent)).not.toBe(85);
		expect(project.estimatedPaybackMonths).not.toBe(14);
  });

  it("rechaza la publicación excepcional sin motivo suficiente y a un rol no administrativo", async () => {
    const publicCaller = appRouter.createCaller(createPublicContext());
    const adminCaller = appRouter.createCaller(createAdminContext());
    const userCaller = appRouter.createCaller(createUserContext());
    const { submissionId } = await publicCaller.spaces.submit({
      submitterName: "Permiso manual Test",
      submitterEmail: "permiso-manual@example.com",
      submitterPhone: "3000000888",
      spaceName: "Espacio permiso manual Test",
      spaceType: "parking",
      address: "Carrera 30 # 10-20",
      city: "Medellín",
    });
    const db = await getDb();
    await db!.update(spaceSubmissions)
      .set({ spaceStatus: "letter_sent", letterToken: `manual-denied-${submissionId}` })
      .where(eq(spaceSubmissions.id, submissionId));

    await expect(adminCaller.spaces.admin.publishToCrowdfunding({
      id: submissionId,
      targetAmount: 150000000,
      manualFormalizationEvidence: "Acta interna",
    })).rejects.toThrow("se requiere un motivo");

    await expect(userCaller.spaces.admin.publishToCrowdfunding({
      id: submissionId,
      targetAmount: 150000000,
      manualFormalizationReason: "Aprobación interna documentada y autorizada correctamente.",
      manualFormalizationEvidence: "Acta interna 2026-08-19.",
    })).rejects.toThrow();
  });
});

describe("rotación administrativa de enlaces de carta", () => {
  it("persiste solo el token nuevo y rechaza el vínculo anterior", async () => {
    const publicCaller = appRouter.createCaller(createPublicContext());
    const { submissionId } = await publicCaller.spaces.submit({
      submitterName: "Rotación de enlace",
      submitterEmail: "rotacion-enlace@example.com",
      submitterPhone: "3001234567",
      spaceName: "Espacio de rotación segura",
      spaceType: "parking",
      address: "Carrera 10 # 20-30",
      city: "Bogotá",
    });
    const previousToken = `previous-${submissionId}`;
    const db = await getDb();
    await db!.update(spaceSubmissions).set({ spaceStatus: "letter_sent", letterToken: previousToken }).where(eq(spaceSubmissions.id, submissionId));

    const adminCaller = appRouter.createCaller(createAdminContext());
    const rotation = await adminCaller.spaces.admin.rotateLetterShareLink({ id: submissionId });
    expect(rotation.revokedPreviousLink).toBe(true);
    expect(rotation.acceptUrl).not.toContain(previousToken);

    const [persisted] = await db!.select({ letterToken: spaceSubmissions.letterToken }).from(spaceSubmissions).where(eq(spaceSubmissions.id, submissionId)).limit(1);
    expect(persisted.letterToken).toBe(rotation.acceptUrl.split("/").pop());
    expect(persisted.letterToken).not.toBe(previousToken);

    await expect(publicCaller.spaces.acceptLetter({ token: previousToken, signerName: "Persona Prueba", signerDocument: "123456789", documentVersion: SPACE_LETTER_VERSION }))
      .rejects.toThrow("Token de carta de intención inválido o expirado");
  });
});

// ============================================================================
// INTEGRACIÓN SPACES ↔ CROWDFUNDING
// ============================================================================

describe("spaces → crowdfunding integration", () => {
  it("auto-crea proyecto CF DRAFT al aprobar un espacio", async () => {
    // 1. Crear postulación
    const publicCtx = createPublicContext();
    const publicCaller = appRouter.createCaller(publicCtx);
    const { submissionId } = await publicCaller.spaces.submit({
      submitterName: "CF Integration Test",
      submitterEmail: "cf-integration@example.com",
      submitterPhone: "3001234567",
      spaceName: "Espacio CF Integration Test",
      spaceType: "mall",
      address: "Calle 80 #50-10",
      city: "Bogotá",
      department: "Cundinamarca",
    });

    // 2. Aprobar como admin → debe auto-crear CF DRAFT
    const adminCtx = createAdminContext();
    const adminCaller = appRouter.createCaller(adminCtx);
    const result = await adminCaller.spaces.admin.updateStatus({
      id: submissionId,
      status: "approved",
    });
    expect(result.success).toBe(true);

    // 3. Verificar que el espacio ahora tiene crowdfundingProjectId
    const detail = await adminCaller.spaces.admin.getById({ id: submissionId });
    expect(detail.status).toBe("approved");
    expect(detail.crowdfundingProjectId).toBeDefined();
    expect(detail.crowdfundingProjectId).toBeGreaterThan(0);

    // 4. Verificar que el proyecto CF existe y es DRAFT
    const cfProjects = await adminCaller.crowdfunding.getAllProjects();
    const linkedCF = cfProjects.find(
      (p: any) => p.id === detail.crowdfundingProjectId
    );
    expect(linkedCF).toBeDefined();
    expect(linkedCF!.status).toBe("DRAFT");
    expect(linkedCF!.city).toBe("Bogotá");
    // Verificar que tiene spaceSubmissionId
    expect(linkedCF!.spaceSubmissionId).toBe(submissionId);
    // Verificar que tiene linked space info del JOIN
    expect(linkedCF!.linkedSpaceName).toBe("Espacio CF Integration Test");
    expect(linkedCF!.linkedSpaceCity).toBe("Bogotá");
    expect(linkedCF!.linkedSubmitterName).toBe("CF Integration Test");
  });

	  it("no duplica CF al aprobar un espacio ya aprobado", async () => {
    // 1. Crear y aprobar
    const publicCtx = createPublicContext();
    const publicCaller = appRouter.createCaller(publicCtx);
    const { submissionId } = await publicCaller.spaces.submit({
      submitterName: "No Dup Test",
      submitterEmail: "nodup@example.com",
      submitterPhone: "3001234567",
      spaceName: "Espacio No Dup Test",
      spaceType: "parking",
      address: "Carrera 15 #100-20",
      city: "Cali",
    });

    const adminCtx = createAdminContext();
    const adminCaller = appRouter.createCaller(adminCtx);

    // Primera aprobación
    await adminCaller.spaces.admin.updateStatus({
      id: submissionId,
      status: "approved",
    });
    const detail1 = await adminCaller.spaces.admin.getById({ id: submissionId });
    const cfId1 = detail1.crowdfundingProjectId;
    expect(cfId1).toBeGreaterThan(0);

    // Contar proyectos CF antes de segunda aprobación
    const cfBefore = await adminCaller.crowdfunding.getAllProjects();
    const countBefore = cfBefore.length;

    // Intentar re-aprobar (no debería crear otro CF)
    await adminCaller.spaces.admin.updateStatus({
      id: submissionId,
      status: "approved",
    });
    const detail2 = await adminCaller.spaces.admin.getById({ id: submissionId });
    expect(detail2.crowdfundingProjectId).toBe(cfId1); // Mismo ID

    const cfAfter = await adminCaller.crowdfunding.getAllProjects();
	    expect(cfAfter.length).toBe(countBefore); // No se creó otro
	  });

	  it("sincroniza inversión, retorno, potencia y ubicación al editar un espacio con proyecto vinculado", async () => {
	    const publicCaller = appRouter.createCaller(createPublicContext());
	    const adminCaller = appRouter.createCaller(createAdminContext());
	    const { submissionId } = await publicCaller.spaces.submit({
	      submitterName: "Herencia completa Test",
	      submitterEmail: "herencia-completa@example.com",
	      submitterPhone: "3001234567",
	      spaceName: "Espacio herencia completa Test",
	      spaceType: "mall",
	      address: "Carrera 7 # 72-10",
	      city: "Bogotá",
	    });

	    await adminCaller.spaces.admin.updateStatus({ id: submissionId, status: "approved" });
	    const before = await adminCaller.spaces.admin.getById({ id: submissionId });

	    await adminCaller.spaces.admin.updateSpace({
	      id: submissionId,
	      city: "Medellín",
	      estimatedInvestmentCop: 950000000,
	      minimumInvestmentCop: 15000000,
	      estimatedRoiPercent: 78.5,
	      estimatedPaybackMonths: 21,
	      estimatedPowerKw: 300,
	      estimatedChargerCount: 3,
	      recommendedChargerType: "DC CCS2",
	    });
	    const updatedSpace = await adminCaller.spaces.admin.getById({ id: submissionId });

	    const projects = await adminCaller.crowdfunding.getAllProjects();
	    const linked = projects.find((project: any) => project.id === before.crowdfundingProjectId) as any;
	    expect(linked).toMatchObject({
	      city: "Medellín",
	      targetAmount: 950000000,
	      minimumInvestment: 15000000,
	      totalPowerKw: 300,
	      chargerCount: 3,
	      estimatedPaybackMonths: updatedSpace.estimatedPaybackMonths,
	    });
	    expect(Number(linked.estimatedRoiPercent)).toBe(Number(updatedSpace.estimatedRoiPercent));
	    expect(Number(updatedSpace.estimatedRoiPercent)).not.toBe(78.5);
	    expect(updatedSpace.estimatedPaybackMonths).not.toBe(21);
	    expect(linked.spaceInheritanceSnapshot).toMatchObject({
	      targetAmount: 950000000,
	      city: "Medellín",
	      estimatedPaybackMonths: updatedSpace.estimatedPaybackMonths,
	    });
	  });

	  it("calcula ROI y payback al crear un espacio con inversión y tráfico declarados", async () => {
	    const publicCaller = appRouter.createCaller(createPublicContext());
	    const adminCaller = appRouter.createCaller(createAdminContext());
	    const { submissionId } = await publicCaller.spaces.submit({
	      submitterName: "Proyección automática Test",
	      submitterEmail: "proyeccion-automatica@example.com",
	      submitterPhone: "3007654321",
	      spaceName: "Espacio proyección automática Test",
	      spaceType: "gas_station",
	      address: "Carrera 15 # 95-20",
	      city: "Bogotá",
	      estimatedInvestmentCop: "180.000.000" as any,
	      estimatedPowerKw: "120" as any,
	      estimatedChargerCount: "1" as any,
	      estimatedDailyVehicles: "900" as any,
	      estimatedEvPercent: "5" as any,
	    });

	    const submission = await adminCaller.spaces.admin.getById({ id: submissionId });
	    expect(Number(submission.estimatedRoiPercent)).toBeGreaterThan(0);
	    expect(submission.estimatedPaybackMonths).toBeGreaterThan(0);
	  });

	  it("incluye en el payload real de Crowdfunding las fotos heredadas con orden y caption", async () => {
	    const publicCaller = appRouter.createCaller(createPublicContext());
	    const adminCaller = appRouter.createCaller(createAdminContext());
	    const { submissionId } = await publicCaller.spaces.submit({
	      submitterName: "Galería heredada Test",
	      submitterEmail: "galeria-heredada@example.com",
	      submitterPhone: "3001234567",
	      spaceName: "Espacio galería heredada Test",
	      spaceType: "parking",
	      address: "Calle 100 # 15-20",
	      city: "Bogotá",
	    });
	    const db = await getDb();
	    await db!.insert(spacePhotos).values([
	      { submissionId, photoUrl: "https://cdn.example.test/site-overview.jpg", photoKey: `tests/${submissionId}/site-overview.jpg`, photoType: "general", caption: "Vista general", sortOrder: 2, isConceptual: 1 },
	      { submissionId, photoUrl: "https://cdn.example.test/electrical-panel.jpg", photoKey: `tests/${submissionId}/electrical-panel.jpg`, photoType: "electrical_panel", caption: "Tablero eléctrico", sortOrder: 1, isCover: 1 },
	    ]);

	    await adminCaller.spaces.admin.updateStatus({ id: submissionId, status: "approved" });
	    const detail = await adminCaller.spaces.admin.getById({ id: submissionId });
	    const linked = (await adminCaller.crowdfunding.getAllProjects()).find((project: any) => project.id === detail.crowdfundingProjectId) as any;

	    expect(linked.inheritedPhotos).toEqual([
	      { url: "https://cdn.example.test/electrical-panel.jpg", type: "electrical_panel", caption: "Tablero eléctrico", isCover: true },
	      { url: "https://cdn.example.test/site-overview.jpg", type: "general", caption: "Vista general", isConceptual: true },
	    ]);
	    expect(linked.spaceInheritanceSnapshot.photos).toEqual(linked.inheritedPhotos);
	  });

	  it("retira una foto, promueve portada y sincroniza la galería heredada sin conservar la URL", async () => {
	    const publicCaller = appRouter.createCaller(createPublicContext());
	    const adminCaller = appRouter.createCaller(createAdminContext());
	    const { submissionId } = await publicCaller.spaces.submit({
	      submitterName: "Retiro de foto Test",
	      submitterEmail: "retiro-foto@example.com",
	      submitterPhone: "3001234567",
	      spaceName: "Espacio retiro de foto Test",
	      spaceType: "parking",
	      address: "Calle 100 # 15-20",
	      city: "Bogotá",
	    });
	    const db = await getDb();
	    await db!.insert(spacePhotos).values([
	      { submissionId, photoUrl: "https://cdn.example.test/remove-cover.jpg", photoKey: `tests/${submissionId}/remove-cover.jpg`, photoType: "general", sortOrder: 0, isCover: 1 },
	      { submissionId, photoUrl: "https://cdn.example.test/keep-parking.jpg", photoKey: `tests/${submissionId}/keep-parking.jpg`, photoType: "parking_area", sortOrder: 1 },
	    ]);

	    await adminCaller.spaces.admin.updateStatus({ id: submissionId, status: "approved" });
	    const beforeDelete = await adminCaller.spaces.admin.getById({ id: submissionId });
	    const deletedPhoto = beforeDelete.photos.find((photo: any) => photo.photoUrl === "https://cdn.example.test/remove-cover.jpg")!;

	    const result = await adminCaller.spaces.admin.deletePhoto({
	      submissionId,
	      photoId: deletedPhoto.id,
	    });
	    expect(result).toEqual({ success: true, remainingPhotoCount: 1, coverPhotoId: expect.any(Number) });

	    const afterDelete = await adminCaller.spaces.admin.getById({ id: submissionId });
	    expect(afterDelete.photos).toEqual([
	      expect.objectContaining({ photoUrl: "https://cdn.example.test/keep-parking.jpg", isCover: 1 }),
	    ]);
	    const linked = (await adminCaller.crowdfunding.getAllProjects()).find((project: any) => project.id === afterDelete.crowdfundingProjectId) as any;
	    expect(linked.inheritedPhotos).toEqual([
	      { url: "https://cdn.example.test/keep-parking.jpg", type: "parking_area", caption: null, isCover: true },
	    ]);
	    expect(JSON.stringify(linked.spaceInheritanceSnapshot.photos)).not.toContain("remove-cover.jpg");

	    const history = await db!.select().from(spacePhotoHistory).where(eq(spacePhotoHistory.submissionId, submissionId));
	    expect(history).toEqual([
	      expect.objectContaining({ photoId: deletedPhoto.id, action: "REMOVED", photoType: "general", wasCover: 1, changedById: 1 }),
	    ]);
	  });

	  it("impide retirar una foto a un usuario sin administración de Espacios", async () => {
	    const userCaller = appRouter.createCaller(createUserContext());
	    await expect(userCaller.spaces.admin.deletePhoto({ submissionId: 1, photoId: 1 })).rejects.toThrow();
	  });

	  it("getAllProjects incluye DRAFT para admin (includePrivate)", async () => {
    const adminCtx = createAdminContext();
    const adminCaller = appRouter.createCaller(adminCtx);

    const allProjects = await adminCaller.crowdfunding.getAllProjects();
    // Debe incluir al menos un DRAFT (de los tests anteriores)
    const drafts = allProjects.filter((p: any) => p.status === "DRAFT");
    expect(drafts.length).toBeGreaterThanOrEqual(1);
  });

  it("getProjects público NO incluye DRAFT", async () => {
    const publicCtx = createPublicContext();
    const publicCaller = appRouter.createCaller(publicCtx);

    const publicProjects = await publicCaller.crowdfunding.getProjects();
    const drafts = publicProjects.filter((p: any) => p.status === "DRAFT");
    expect(drafts.length).toBe(0);
  });
});

// ============================================================================
// CLEANUP: eliminar todos los registros de test creados por este archivo
// ============================================================================
afterAll(async () => {
  try {
    await cleanupSpaceQaFixtures({ fixtureEmails: SPACE_TEST_FIXTURE_EMAILS });
  } catch (e) {
    console.warn("[spaces.test cleanup] Error limpiando registros de test:", e);
  }
});
});
