/**
 * Privacy Controller - GDPR Compliance Endpoints
 * Handles data export (Right to Access) and deletion (Right to Erasure)
 */

import { Request, Response, NextFunction } from 'express';
import { PrivacyService, ExportPackage } from './service';
import { TokenPayload } from '../../modules/auth/types';
import { successResponse, createdResponse } from '../../shared/utils/apiResponse';
import { AppError } from '../../shared/exceptions';

export class PrivacyController {
  constructor(private privacyService: PrivacyService) {}

  /**
   * GET /privacy/export
   * Export all user data (GDPR Right to Access - Article 15)
   */
  async exportData(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = (req as any).user?.sub;
      if (!userId) {
        throw new AppError('User not authenticated', 401, 'NOT_AUTHENTICATED');
      }
      const exportData: ExportPackage = await this.privacyService.exportUserData(userId);

      // Set headers for file download
      const filename = `reviewai-data-export-${userId}-${new Date().toISOString().split('T')[0]}.json`;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      // Log the export request
      req.logger?.info({ userId }, 'Data export requested and completed');

      res.json(exportData);
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /privacy/account
   * Delete user account and all data (GDPR Right to Erasure - Article 17)
   */
  async deleteAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = (req as any).user?.sub;
      if (!userId) {
        throw new AppError('User not authenticated', 401, 'NOT_AUTHENTICATED');
      }

      if ((req as any).user?.role === 'admin') {
        throw new AppError('Admin accounts cannot be deleted.', 403, 'FORBIDDEN');
      }

      // Confirm deletion via query parameter (prevents accidental deletions)
      const confirmed = req.query.confirmed === 'true';
      if (!confirmed) {
        throw new AppError(
          'Deletion requires confirmation. Add ?confirmed=true to request.',
          400,
          'VALIDATION_ERROR',
          { message: 'Account deletion requires explicit confirmation' }
        );
      }

      await this.privacyService.deleteUserAccount(userId);

      // Log the deletion
      req.logger?.info({ userId }, 'Account deletion completed via GDPR request');

      res.json(successResponse(null, 'Account and all associated data have been permanently deleted'));
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /privacy/business/:businessId
   * Delete business data (for business owner)
   */
  async deleteBusiness(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = (req as any).user?.sub;
      if (!userId) {
        throw new AppError('User not authenticated', 401, 'NOT_AUTHENTICATED');
      }
      const { businessId } = req.params;

      // Confirm deletion
      const confirmed = req.query.confirmed === 'true';
      if (!confirmed) {
        throw new AppError(
          'Deletion requires confirmation. Add ?confirmed=true to request.',
          400,
          'VALIDATION_ERROR',
          { message: 'Business deletion requires explicit confirmation' }
        );
      }

      await this.privacyService.deleteBusinessData(businessId, userId);

      req.logger?.info({ userId, businessId }, 'Business data deletion completed via GDPR request');

      res.json(successResponse(null, 'Business and all associated data have been permanently deleted'));
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /privacy/info
   * Get information about data processing for Review Pilot (ReviewAI)
   */
  async getPrivacyInfo(_req: Request, res: Response, _next: NextFunction): Promise<void> {
    const privacyInfo = {
      service_provider: {
        legal_name: 'Project Alpha IT Solutions',
        legal_structure: 'Sole Proprietorship',
        proprietor: 'Devanshi Nema',
        grievance_officer: 'Devanshi Nema',
        grievance_officer_designation: 'Proprietor & Grievance Officer',
        product: 'Review Pilot (ReviewAI)',
        country: 'India',
        business_address:
          '09, Shujalpur Vale Nema Ji, Purana Bus Stand, A.B. Road, Sarangpur, District Rajgarh, Madhya Pradesh – 465697, India',
        udyam_registration: 'Completed (MSME-DFO Jurisdiction: Indore, Madhya Pradesh)',
        contact: 'projectalphaitsolution@gmail.com',
        phone: '+91 8839660512',
        policy_version: '1.0',
        effective_date: '2026-12-09',
      },
      purposes: [
        {
          purpose: 'Provide QR feedback and AI/template-assisted review drafting service',
          data_categories: ['Business info', 'QR scan logs', 'Ratings, tags & review drafts', 'Usage metrics'],
        },
        {
          purpose: 'Billing and subscription management',
          data_categories: ['Business info', 'Razorpay order & payment references', 'Subscription history'],
        },
        {
          purpose: 'Security, audit trails, and fraud prevention',
          data_categories: ['IP addresses', 'User agents', 'Audit logs'],
        },
      ],
      service_providers: [
        { name: 'Supabase', purpose: 'PostgreSQL database and storage infrastructure' },
        { name: 'Google (Gemini API)', purpose: 'AI-assisted review draft generation (with local template fallback)' },
        { name: 'Razorpay', purpose: 'Payment gateway processing (INR)' },
        { name: 'Vercel', purpose: 'Frontend web hosting' },
        { name: 'Render', purpose: 'Backend API hosting' },
        { name: 'Sentry', purpose: 'Application error monitoring (cookies stripped)' },
        { name: 'Resend', purpose: 'Configured for transactional email delivery' },
      ],
      user_rights: [
        'Account data export - GET /privacy/export',
        'Profile rectification - PATCH /auth/me',
        'Account deletion - DELETE /privacy/account?confirmed=true (or via projectalphaitsolution@gmail.com)',
        'Business data deletion - DELETE /privacy/business/:businessId?confirmed=true (or via projectalphaitsolution@gmail.com)',
        'Privacy inquiries and grievance redressal - projectalphaitsolution@gmail.com',
      ],
      policies: {
        privacy_policy: 'https://www.review-pilot.store/privacy',
        data_deletion_policy: 'https://www.review-pilot.store/data-deletion',
        contact: 'https://www.review-pilot.store/contact',
      },
    };

    res.json(successResponse(privacyInfo, 'Privacy information retrieved'));
  }
}