import { Router } from 'express';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import Notification from '../models/Notification.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = {
      $or: [
        { recipientUserId: req.user._id },
        { recipientUserId: null, recipientRole: req.user.role },
      ],
    };
    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .limit(30)
        .populate('relatedPatientId', 'patientCode fullName')
        .populate('relatedVisitId', 'visitNumber tokenNumber status')
        .lean(),
      Notification.countDocuments({ ...filter, isRead: false }),
    ]);

    return sendSuccess(res, {
      message: 'Notifications retrieved.',
      data: { notifications, unreadCount },
    });
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const notif = await Notification.findOneAndUpdate(
      {
        _id: req.params.id,
        $or: [
          { recipientUserId: req.user._id },
          { recipientUserId: null, recipientRole: req.user.role },
        ],
      },
      { isRead: true, readAt: new Date() },
      { new: true }
    );
    return sendSuccess(res, {
      message: 'Notification marked read.',
      data: { notification: notif },
    });
  })
);

router.patch(
  '/read-all',
  asyncHandler(async (req, res) => {
    await Notification.updateMany(
      {
        isRead: false,
        $or: [
          { recipientUserId: req.user._id },
          { recipientUserId: null, recipientRole: req.user.role },
        ],
      },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return sendSuccess(res, { message: 'All notifications marked read.' });
  })
);

export default router;
